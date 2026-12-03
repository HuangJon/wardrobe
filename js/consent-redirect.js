// Moves an approval request from /oauth/consent/ to the app itself, keeping its authorization_id.
const id = new URLSearchParams(location.search).get('authorization_id');
const target = new URL('../../', location.href);
if (id && /^[A-Za-z0-9_-]{1,200}$/.test(id)) target.searchParams.set('authorization_id', id);
location.replace(target.href);
