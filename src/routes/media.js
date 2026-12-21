/**
 * Photo uploads.
 *
 * The browser resizes and re-encodes every photo before upload (max 1600 px,
 * WebP or JPEG). Re-encoding through a canvas also strips EXIF data such as
 * GPS location. The server then checks the file's real type from its magic
 * bytes and its size before storing it.
 *
 *   POST   /api/media            raw image body  -> { id, url }
 *   GET    /api/media/:id        the image (long-lived cache)
 *   DELETE /api/media/:id        owner only
 *   PUT    /api/profile/avatar   { mediaId | null }
 *
 * Listings attach uploaded images by sending `images: [id, ...]` on create or
 * update; see attachImages() which resources.js calls.
 */
const express = require('express');
const { pool, withTransaction } = require('../db');
const { HttpError, asyncRoute, rateLimit, publicUser, USER_COLUMNS } = require('../middleware');

const router = express.Router();
const MAX_BYTES = 1600000;
const MAX_PER_LISTING = 5;

/** Identify the image type from its first bytes; never trust the client's header. */
function sniff(buf) {
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return 'image/png';
  return null;
}

const uploadLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 120, key: req => `upload:${req.user.id}`, message: 'Upload limit reached. Try again in an hour.' });

router.post('/media', uploadLimiter, express.raw({ type: ['image/*', 'application/octet-stream'], limit: MAX_BYTES }), asyncRoute(async (req, res) => {
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) throw new HttpError(400, 'Choose an image to upload.');
  const mime = sniff(buf);
  if (!mime) throw new HttpError(415, 'Only JPG, PNG or WebP images are allowed.');
  const width = Number(req.get('x-image-width')) || null;
  const height = Number(req.get('x-image-height')) || null;
  // Tidy up uploads that were never attached to anything (abandoned forms).
  await pool.query("delete from public.media where owner_id=$1 and target_id is null and created_at < now() - interval '1 day'", [req.user.id]);
  const { rows } = await pool.query(
    'insert into public.media(owner_id,mime,bytes,size,width,height) values($1,$2,$3,$4,$5,$6) returning id',
    [req.user.id, mime, buf, buf.length, width, height]
  );
  res.status(201).json({ id: rows[0].id, url: `/api/media/${rows[0].id}` });
}));

router.get('/media/:id', asyncRoute(async (req, res) => {
  const { rows } = await pool.query('select mime,bytes from public.media where id=$1', [req.params.id]);
  if (!rows[0]) throw new HttpError(404, 'Image not found.');
  res.set({ 'Content-Type': rows[0].mime, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
  res.send(rows[0].bytes);
}));

router.delete('/media/:id', asyncRoute(async (req, res) => {
  const { rowCount } = await pool.query('delete from public.media where id=$1 and owner_id=$2', [req.params.id, req.user.id]);
  if (!rowCount) throw new HttpError(404, 'Image not found.');
  await pool.query('update public.users set avatar_id=null where id=$1 and avatar_id=$2', [req.user.id, req.params.id]);
  res.json({ ok: true });
}));

router.put('/profile/avatar', asyncRoute(async (req, res) => {
  const mediaId = req.body && req.body.mediaId ? String(req.body.mediaId) : null;
  const user = await withTransaction(async client => {
    // Serialize avatar changes for this account and prevent a listing photo
    // from being reassigned while another request is attaching it.
    await client.query('select id from public.users where id=$1 for update', [req.user.id]);
    if (mediaId) {
      const { rowCount } = await client.query(
        "select 1 from public.media where id=$1 and owner_id=$2 and (target_id is null or (target_kind='avatar' and target_id=$2)) for update",
        [mediaId, req.user.id]
      );
      if (!rowCount) throw new HttpError(400, 'Upload an unused photo first.');
      await client.query("update public.media set target_kind='avatar', target_id=$2 where id=$1", [mediaId, req.user.id]);
    }
    // Remove the previous avatar file and update the profile atomically.
    await client.query("delete from public.media where owner_id=$1 and target_kind='avatar' and id is distinct from $2", [req.user.id, mediaId]);
    const { rows } = await client.query(`update public.users set avatar_id=$1,updated_at=now() where id=$2 returning ${USER_COLUMNS}`, [mediaId, req.user.id]);
    return rows[0];
  });
  res.json({ user: publicUser(user) });
}));

/**
 * Attach the given uploaded image ids to a listing, in order. Images that
 * were attached before but are no longer in the list are deleted.
 * Every id must belong to the current user.
 */
async function attachImages(client, { kind, targetId, userId, ids }) {
  if (ids === undefined) return; // field omitted: leave images unchanged
  if (!Array.isArray(ids)) throw new HttpError(400, 'Images must be a list.');
  const unique = [...new Set(ids.map(String))];
  if (unique.length > MAX_PER_LISTING) throw new HttpError(400, `You can add up to ${MAX_PER_LISTING} photos.`);
  if (unique.length) {
    const { rows } = await client.query(
      'select id from public.media where id=any($1::uuid[]) and owner_id=$2 and (target_id is null or (target_kind=$3 and target_id=$4))',
      [unique, userId, kind, targetId]
    );
    if (rows.length !== unique.length) throw new HttpError(400, 'One of the photos could not be found. Please upload it again.');
  }
  await client.query('delete from public.media where target_kind=$1 and target_id=$2 and not (id = any($3::uuid[]))', [kind, targetId, unique]);
  for (const [position, id] of unique.entries()) {
    await client.query('update public.media set target_kind=$1,target_id=$2,position=$3 where id=$4', [kind, targetId, position, id]);
  }
}

module.exports = { router, attachImages, MAX_PER_LISTING };
