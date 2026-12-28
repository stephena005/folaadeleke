// Test-deploy lock: every request needs the password. Fails closed.
export default {
  async fetch(request, env) {
    const expected = env.GATE_PASSWORD && 'Basic ' + btoa('fola:' + env.GATE_PASSWORD);
    if (!expected || request.headers.get('authorization') !== expected) {
      return new Response('Password required', { status: 401, headers: { 'www-authenticate': 'Basic realm="test", charset="UTF-8"' } });
    }
    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    out.headers.set('x-robots-tag', 'noindex, nofollow');
    return out;
  },
};
