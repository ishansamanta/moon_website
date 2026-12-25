import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

function getJwtPayload(token: string) {
  const part = token.split('.')[1];
  if (!part) throw new Error('Invalid access token.');
  const normalized = part.replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(atob(normalized));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'Sign in again to continue.' }, 401);

    // Validate the caller's JWT with Supabase before trusting its MFA claims.
    const callerClient = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: callerData, error: callerError } = await callerClient.auth.getUser(token);
    if (callerError || !callerData.user) return json({ error: 'Your session is invalid. Please sign in again.' }, 401);

    const claims = getJwtPayload(token);
    if (claims.aal !== 'aal2') return json({ error: 'Verify Google Authenticator before managing administrators.' }, 403);
    if (callerData.user.app_metadata?.role !== 'admin') return json({ error: 'Administrator access is required.' }, 403);

    const admin = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');

    const findUserByEmail = async (email: string) => {
      const normalized = email.trim().toLowerCase();
      for (let page = 1; page <= 20; page++) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        const match = data.users.find((user) => user.email?.toLowerCase() === normalized);
        if (match) return match;
        if (data.users.length < 1000) break;
      }
      return null;
    };

    if (action === 'list') {
      const admins: { id: string; email: string; created_at: string }[] = [];
      for (let page = 1; page <= 20; page++) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        for (const user of data.users) {
          if (user.app_metadata?.role === 'admin') {
            admins.push({ id: user.id, email: user.email || '(no email)', created_at: user.created_at });
          }
        }
        if (data.users.length < 1000) break;
      }
      return json({ admins });
    }

    if (action === 'grant') {
      const email = String(body.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Enter a valid Gmail/email address.' }, 400);
      if (email === callerData.user.email?.toLowerCase()) return json({ error: 'You already have administrator access.' }, 400);

      let target = await findUserByEmail(email);
      if (!target) {
        const siteUrl = Deno.env.get('SITE_URL');
        const inviteOptions = siteUrl ? { redirectTo: `${siteUrl.replace(/\/$/, '')}/admin.html?moon_invite=1` } : undefined;
        const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, inviteOptions);
        if (inviteError) throw inviteError;
        target = invited.user;
      }
      if (!target) throw new Error('Could not create or locate that account.');

      const { error: updateError } = await admin.auth.admin.updateUserById(target.id, {
        app_metadata: { ...(target.app_metadata || {}), role: 'admin' },
      });
      if (updateError) throw updateError;
      return json({ success: true, message: `Administrator access granted to ${email}. They must set up their own Google Authenticator before entering the dashboard.` });
    }

    if (action === 'revoke') {
      const userId = String(body.userId || '');
      if (!userId) return json({ error: 'Choose an administrator to remove.' }, 400);
      if (userId === callerData.user.id) return json({ error: 'You cannot remove your own administrator access from this screen.' }, 400);

      const { data: targetData, error: targetError } = await admin.auth.admin.getUserById(userId);
      if (targetError) throw targetError;
      const target = targetData.user;
      if (!target || target.app_metadata?.role !== 'admin') return json({ error: 'That account is not an administrator.' }, 404);

      let adminCount = 0;
      for (let page = 1; page <= 20; page++) {
        const { data: pageData, error: listError } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (listError) throw listError;
        adminCount += pageData.users.filter((user) => user.app_metadata?.role === 'admin').length;
        if (pageData.users.length < 1000) break;
      }
      if (adminCount <= 1) return json({ error: 'At least one administrator must remain.' }, 400);

      const nextMetadata = { ...(target.app_metadata || {}) };
      delete nextMetadata.role;
      const { error: revokeError } = await admin.auth.admin.updateUserById(userId, { app_metadata: nextMetadata });
      if (revokeError) throw revokeError;
      return json({ success: true, message: `Administrator access removed from ${target.email || 'the selected account'}.` });
    }

    return json({ error: 'Unknown action.' }, 400);
  } catch (error) {
    console.error('admin-users error:', error);
    return json({ error: error instanceof Error ? error.message : 'Unexpected server error.' }, 500);
  }
});
