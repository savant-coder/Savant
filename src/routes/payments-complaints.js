const express = require('express');
const { pool, withTransaction } = require('../db');
const { asyncRoute, HttpError, requireAdmin, rateLimit } = require('../middleware');
const mailer = require('../mailer');
const gateway = require('./gateway');
const router = express.Router();
const complaintLimiter = rateLimit({windowMs:3600000,max:5,key:req=>'complaint:'+req.user.id,message:'Please wait before submitting another complaint.'});
const categories = ['Payment','User behavior','Listing or request','Account','Technical issue','Other'];
const states = ['Submitted','Under Review','Resolved','Rejected'];
function clean(v,n){return typeof v==='string'?v.trim().slice(0,n):'';}
function parseImage(data,max=120*1024){
  if(!data)return null;
  const m=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(data);
  if(!m)throw new HttpError(400,'Upload a PNG, JPEG or WebP image.');
  const bytes=Buffer.from(m[2],'base64');
  if(!bytes.length||bytes.length>max)throw new HttpError(400,'The image is too large.');
  const sig=m[1]==='image/png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    :m[1]==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[bytes.length-2]===255&&bytes[bytes.length-1]===217
    :bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';
  if(!sig)throw new HttpError(400,'The file contents do not match its image type.');
  return {mime:m[1],bytes};
}
function serveImage(res,row){if(!row)throw new HttpError(404,'Image not found.');res.set({'Content-Type':row.mime,'Content-Length':row.bytes.length,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});return res.send(row.bytes);}
function canViewPrivatePaymentDetails(userId,a){return Boolean(a&&userId===a.payer_id);}
function canTransition(userId,a,next){return (next==='Payment Reported'&&userId===a.payer_id&&a.status==='Awaiting Payment')||(next==='Payment Received'&&userId===a.payee_id&&a.status==='Payment Reported')||(next==='Payment Disputed'&&(userId===a.payer_id||userId===a.payee_id)&&['Awaiting Payment','Payment Reported','Payment Received'].includes(a.status));}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function getArrangement(id,userId){
  if(!UUID.test(String(id||'')))throw new HttpError(400,'Invalid payment arrangement ID.');
  const q=await pool.query(`select a.* from public.payment_arrangements a
    where a.id=$1 and (a.payer_id=$2 or a.payee_id=$2)
    and ((a.request_source='proposals' and exists(select 1 from public.proposals r where r.id=a.request_id and r.status='Accepted'))
      or (a.request_source='enquiries' and exists(select 1 from public.enquiries r where r.id=a.request_id and r.status='Accepted'))
      or (a.request_source='tutoring_requests' and exists(select 1 from public.tutoring_requests r where r.id=a.request_id and r.status='Accepted')))`,[id,userId]);
  if(!q.rows[0])throw new HttpError(404,'Payment arrangement not found.');
  return q.rows[0];
}

/* Payment details remain private to their owner and, for an accepted arrangement, its payer. */
router.get('/account/payment-details',asyncRoute(async(req,res)=>{const q=await pool.query('select upi_id,(qr_bytes is not null) as has_qr from public.payment_profiles where user_id=$1',[req.user.id]);res.json({details:q.rows[0]||{upi_id:'',has_qr:false}});}));
router.put('/account/payment-details',asyncRoute(async(req,res)=>{const upi=clean(req.body&&req.body.upiId,100);if(upi&&!/^[\w.\-]{2,256}@[\w.-]{2,64}$/.test(upi))throw new HttpError(400,'Enter a valid UPI ID.');await pool.query('insert into public.payment_profiles(user_id,upi_id) values($1,$2) on conflict(user_id) do update set upi_id=excluded.upi_id,updated_at=now()',[req.user.id,upi||null]);res.json({ok:true});}));
router.put('/account/payment-details/qr',asyncRoute(async(req,res)=>{const image=parseImage(req.body&&req.body.imageData);if(!image)throw new HttpError(400,'Choose a QR image first.');await pool.query('insert into public.payment_profiles(user_id,qr_bytes,qr_mime) values($1,$2,$3) on conflict(user_id) do update set qr_bytes=excluded.qr_bytes,qr_mime=excluded.qr_mime,updated_at=now()',[req.user.id,image.bytes,image.mime]);res.json({ok:true});}));
router.delete('/account/payment-details/qr',asyncRoute(async(req,res)=>{await pool.query('update public.payment_profiles set qr_bytes=null,qr_mime=null,updated_at=now() where user_id=$1',[req.user.id]);res.json({ok:true});}));
router.get('/account/payment-details/qr',asyncRoute(async(req,res)=>{const q=await pool.query('select qr_bytes as bytes,qr_mime as mime from public.payment_profiles where user_id=$1',[req.user.id]);return serveImage(res,q.rows[0]&&q.rows[0].bytes?q.rows[0]:null);}));
router.get('/payments',asyncRoute(async(req,res)=>{const q=await pool.query("select a.id,a.kind,a.status,a.created_at,a.updated_at,a.payer_id,a.payee_id,case when a.payer_id=$1 then 'payer' else 'payee' end as role,case when a.payer_id=$1 then payee.name else payer.name end as other_name,a.request_source,a.request_id,coalesce((select json_agg(json_build_object('status',e.to_status,'at',e.created_at,'actor',u.name) order by e.created_at) from public.payment_status_events e join public.users u on u.id=e.actor_id where e.arrangement_id=a.id),'[]'::json) as events from public.payment_arrangements a join public.users payer on payer.id=a.payer_id join public.users payee on payee.id=a.payee_id where a.payer_id=$1 or a.payee_id=$1 order by a.created_at desc",[req.user.id]);const extra=await gateway.gatewayInfo(q.rows,req.user.id);res.json({arrangements:q.rows.map(a=>({...a,...(extra[a.id]||{})}))});}));
router.get('/payments/:id/details',asyncRoute(async(req,res)=>{const a=await getArrangement(req.params.id,req.user.id);if(!canViewPrivatePaymentDetails(req.user.id,a))throw new HttpError(403,'Only the payer can view recipient payment details.');if(!(await gateway.directUpiAllowed(a)))throw new HttpError(403,'This person is not verified yet, so payment goes through Savant escrow. Use Pay online.');const q=await pool.query('select upi_id,(qr_bytes is not null) as has_qr from public.payment_profiles where user_id=$1',[a.payee_id]);res.json({details:q.rows[0]||{upi_id:null,has_qr:false}});}));
router.get('/payments/:id/qr',asyncRoute(async(req,res)=>{const a=await getArrangement(req.params.id,req.user.id);if(!canViewPrivatePaymentDetails(req.user.id,a))throw new HttpError(403,'Only the payer can view recipient QR code.');if(!(await gateway.directUpiAllowed(a)))throw new HttpError(403,'This person is not verified yet, so payment goes through Savant escrow. Use Pay online.');const q=await pool.query('select qr_bytes as bytes,qr_mime as mime from public.payment_profiles where user_id=$1',[a.payee_id]);return serveImage(res,q.rows[0]&&q.rows[0].bytes?q.rows[0]:null);}));
router.patch('/payments/:id/status',asyncRoute(async(req,res)=>{if(!UUID.test(String(req.params.id||'')))throw new HttpError(400,'Invalid payment arrangement ID.');const next=clean(req.body&&req.body.status,40);if(!['Payment Reported','Payment Received','Payment Disputed'].includes(next))throw new HttpError(400,'Choose a valid payment status.');await withTransaction(async c=>{const q=await c.query('select * from public.payment_arrangements where id=$1 for update',[req.params.id]);const a=q.rows[0];if(!a||(a.payer_id!==req.user.id&&a.payee_id!==req.user.id))throw new HttpError(404,'Payment arrangement not found.');if(!canTransition(req.user.id,a,next))throw new HttpError(409,'That payment status change is not allowed.');if(next==='Payment Reported'&&!(await gateway.directUpiAllowed(a)))throw new HttpError(409,'This person is not verified yet, so payment has to go through Savant escrow. Use Pay online.');await c.query('update public.payment_arrangements set status=$1,updated_at=now() where id=$2',[next,a.id]);await c.query('insert into public.payment_status_events(arrangement_id,actor_id,from_status,to_status) values($1,$2,$3,$4)',[a.id,req.user.id,a.status,next]);});res.json({ok:true,status:next});}));

async function deliverComplaint(id){
 const claim=await pool.query("update public.complaint_notifications set attempts=attempts+1,last_error='sending',updated_at=now() where complaint_id=$1 and sent_at is null and (last_error is distinct from 'sending' or updated_at < now()-interval '5 minutes') returning complaint_id",[id]);
 if(!claim.rowCount)return false;
 const q=await pool.query(`
  select c.id,c.reference,c.category,c.subject,c.description,c.urgency,c.status,c.created_at,
         c.payment_arrangement_id,u.name as student_name,u.email as student_email,
         a.mime as attachment_mime,a.bytes as attachment_bytes
  from public.complaints c
  join public.users u on u.id=c.user_id
  left join public.complaint_attachments a on a.complaint_id=c.id
  where c.id=$1
 `,[id]);
 if(!q.rows[0])return false;
 const c=q.rows[0];
 const submittedAt=new Date(c.created_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
 const details=[
  'A complaint has been submitted on Savant.',
  '',
  'COMPLAINT DETAILS',
  'Reference: '+c.reference,
  'Category: '+c.category,
  'Subject: '+c.subject,
  'Urgency: '+(c.urgency||'Normal'),
  'Status: '+c.status,
  'Submitted: '+submittedAt+' (IST)',
  '',
  'STUDENT DETAILS',
  'Name: '+c.student_name,
  'Email: '+c.student_email,
  '',
  'DESCRIPTION',
  c.description,
  '',
  'RELATED INFORMATION',
  'Linked payment arrangement: '+(c.payment_arrangement_id||'None'),
  'Screenshot attached: '+(c.attachment_bytes?'Yes — the original screenshot is attached to this email.':'No'),
  '',
  'Please review and respond to this complaint in the Savant admin dashboard.',
  'This email contains the submitted complaint details. Private payment credentials (such as UPI IDs, QR codes, passwords or OTPs) are never included.'
 ].join('\\n');
 try{
  const attachments=c.attachment_bytes?[{filename:'savant-complaint-'+c.reference+(c.attachment_mime==='image/png'?'.png':c.attachment_mime==='image/webp'?'.webp':'.jpg'),content:c.attachment_bytes,contentType:c.attachment_mime}]:[];
  const result=await mailer.sendMail({to:'savant8wd@gmail.com',subject:'[Savant Complaint] '+c.reference+' — '+c.subject,text:details,attachments});
  if(!result.delivered)throw Object.assign(new Error('Email provider did not deliver the notification.'),{code:'NOT_DELIVERED'});
  await pool.query('update public.complaint_notifications set sent_at=now(),last_error=null,updated_at=now() where complaint_id=$1',[id]);
  return true;
 }catch(e){
  await pool.query('update public.complaint_notifications set last_error=$2,updated_at=now() where complaint_id=$1',[id,String(e.code||'EMAIL_ERROR').slice(0,80)]).catch(()=>{});
  return false;
 }
}
router.post('/complaints',complaintLimiter,asyncRoute(async(req,res)=>{const category=clean(req.body&&req.body.category,40),subject=clean(req.body&&req.body.subject,120),description=clean(req.body&&req.body.description,5000),key=clean(req.get('Idempotency-Key')||(req.body&&req.body.idempotencyKey),80);if(!categories.includes(category)||subject.length<4||description.length<10)throw new HttpError(400,'Choose a category and enter a subject and details.');if(!/^[\w-]{16,80}$/.test(key))throw new HttpError(400,'Please refresh the form and try again.');const image=parseImage(req.body&&req.body.attachmentData,100*1024);const pid=req.body&&req.body.paymentArrangementId||null;const out=await withTransaction(async c=>{if(pid){const p=await c.query('select id from public.payment_arrangements where id=$1 and (payer_id=$2 or payee_id=$2)',[pid,req.user.id]);if(!p.rowCount)throw new HttpError(403,'You can only attach a payment you are involved in.');}let q=await c.query('insert into public.complaints(user_id,category,subject,description,payment_arrangement_id,idempotency_key) values($1,$2,$3,$4,$5,$6) on conflict(user_id,idempotency_key) do nothing returning id,reference,status,created_at',[req.user.id,category,subject,description,pid,key]);if(!q.rowCount){q=await c.query('select id,reference,status,created_at from public.complaints where user_id=$1 and idempotency_key=$2',[req.user.id,key]);return {item:q.rows[0],duplicate:true};}const item=q.rows[0];if(image)await c.query('insert into public.complaint_attachments(complaint_id,mime,bytes) values($1,$2,$3)',[item.id,image.mime,image.bytes]);await c.query('insert into public.complaint_history(complaint_id,actor_id,to_status) values($1,$2,$3)',[item.id,req.user.id,item.status]);await c.query('insert into public.complaint_notifications(complaint_id) values($1)',[item.id]);return {item,duplicate:false};});if(!out.duplicate)await deliverComplaint(out.item.id);res.status(201).json({complaint:out.item,saved:true});}));
router.get('/complaints/mine',asyncRoute(async(req,res)=>{const q=await pool.query('select id,reference,category,subject,status,created_at,updated_at from public.complaints where user_id=$1 order by created_at desc',[req.user.id]);res.json({complaints:q.rows});}));
router.get('/complaints/:id/attachment',asyncRoute(async(req,res)=>{const q=await pool.query('select a.mime,a.bytes from public.complaint_attachments a join public.complaints c on c.id=a.complaint_id where c.id=$1 and c.user_id=$2',[req.params.id,req.user.id]);return serveImage(res,q.rows[0]);}));
router.get('/admin/complaints',requireAdmin,asyncRoute(async(req,res)=>{const q=await pool.query('select c.id,c.reference,c.category,c.subject,c.description,c.status,c.created_at,c.updated_at,c.payment_arrangement_id,u.email,u.name,n.attempts,n.sent_at,n.last_error,(select true from public.complaint_attachments a where a.complaint_id=c.id limit 1) as has_attachment from public.complaints c join public.users u on u.id=c.user_id join public.complaint_notifications n on n.complaint_id=c.id order by c.created_at desc limit 200');res.json({complaints:q.rows});}));
router.get('/admin/complaints/:id/attachment',requireAdmin,asyncRoute(async(req,res)=>{const q=await pool.query('select mime,bytes from public.complaint_attachments where complaint_id=$1',[req.params.id]);return serveImage(res,q.rows[0]);}));
router.patch('/admin/complaints/:id',requireAdmin,asyncRoute(async(req,res)=>{const status=clean(req.body&&req.body.status,40),note=clean(req.body&&req.body.internalNote,3000);if(!states.includes(status))throw new HttpError(400,'Choose a valid complaint status.');await withTransaction(async c=>{const q=await c.query('select status from public.complaints where id=$1 for update',[req.params.id]);if(!q.rows[0])throw new HttpError(404,'Complaint not found.');await c.query('update public.complaints set status=$1,updated_at=now() where id=$2',[status,req.params.id]);await c.query('insert into public.complaint_history(complaint_id,actor_id,from_status,to_status,internal_note) values($1,$2,$3,$4,$5)',[req.params.id,req.user.id,q.rows[0].status,status,note||null]);});res.json({ok:true});}));
router.post('/admin/complaints/:id/retry-email',requireAdmin,asyncRoute(async(req,res)=>{const q=await pool.query('select sent_at from public.complaint_notifications where complaint_id=$1',[req.params.id]);if(!q.rows[0])throw new HttpError(404,'Complaint not found.');if(q.rows[0].sent_at)throw new HttpError(409,'Notification already delivered.');await deliverComplaint(req.params.id);res.json({ok:true});}));
router.canTransition = canTransition;
router.canViewPrivatePaymentDetails = canViewPrivatePaymentDetails;
router.parsePrivateImage = parseImage;
router.deliverComplaint = deliverComplaint;
router.complaintCategories = categories;
module.exports=router;
