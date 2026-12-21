'use strict';

function verificationOf(user) {
  return user.email_verified_at ? 'verified' : null;
}

/** Shape of the user object sent to the browser (never includes the password hash). */
function publicUser(user) {
  return {
    id: user.id, name: user.name, email: user.email, role: user.role, college: user.college, course: user.course,
    city: user.city, bio: user.bio, skills: user.skills, monthlyBudget: Number(user.monthly_budget || 0),
    emailVerified: Boolean(user.email_verified_at), createdAt: user.created_at, lastLoginAt: user.last_login_at,
    avatarUrl: user.avatar_id ? `/api/media/${user.avatar_id}` : null,
    headline: user.headline || '', links: user.links || '', resumeId: user.resume_id || null, verification: verificationOf(user),
    username: user.username || null, allowDms: user.allow_dms !== false
  };
}

module.exports = { publicUser };
