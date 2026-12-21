/**
 * Instagram profile sign-up form → beehiiv.
 *
 * The form on the Instagram profile is a Meta lead form: signups land in
 * Meta's Leads Center and nowhere else, so they never fired beehiiv's
 * signup automation. Every half hour (LEADS_CRON) this polls the Page's
 * lead forms for new leads, creates each address as a beehiiv subscriber,
 * then adds the `instagram` tag. The live welcome automation has a
 * "tag added: instagram" trigger, so the tag is what sends the welcome
 * (an import-time tag would not fire it; an API tag does).
 *
 * Polling, not Meta's leadgen webhook: a webhook only delivers real leads
 * to an app in Live mode, while reading your own Page's leads with a Page
 * token works from an app left in Development mode.
 *
 * State in KV (CLAIMS):
 *   meta:leads-since   unix seconds; only leads created after this are read
 *   lead:<id>          a lead already handled (30 days)
 *   meta:last-leads    summary of the last run, shown on /health
 *
 * Config: META_PAGE_ID (var), META_PAGE_TOKEN (secret), optional
 * META_FORM_IDS (comma list; default every form on the Page),
 * META_GRAPH_VERSION, LEADS_SINCE (ISO; first run only), LEADS_TAG,
 * LEADS_MAX_PER_RUN, LEADS_ENABLED. Needs BEEHIIV_API_KEY and
 * BEEHIIV_PUBLICATION_ID, already set for the reminder.
 */

export const LEADS_CRON = '22,52 * * * *';
export const LEADS_MINUTES = [22, 52]; // the :22 and :52 firings of HOURLY_CRON in index.js

const SINCE_KEY = 'meta:leads-since';
const LEAD_MEMORY_TTL = 60 * 60 * 24 * 30;
const OVERLAP_SECONDS = 300; // re-read a little before `since`; lead:<id> stops repeats

export function config(env) {
  return {
    enabled: String(env.LEADS_ENABLED || '').toLowerCase() === 'true',
    pageId: env.META_PAGE_ID || '',
    pageToken: env.META_PAGE_TOKEN || '',
    formIds: String(env.META_FORM_IDS || '').split(',').map((s) => s.trim()).filter(Boolean),
    graph: `https://graph.facebook.com/${env.META_GRAPH_VERSION || 'v24.0'}`,
    tag: (env.LEADS_TAG || 'instagram').toLowerCase(),
    maxPerRun: Number(env.LEADS_MAX_PER_RUN || 15),
    firstSince: env.LEADS_SINCE ? Math.floor(Date.parse(env.LEADS_SINCE) / 1000) : null,
  };
}

export async function runLeads(env, now = new Date()) {
  const cfg = config(env);
  if (!cfg.enabled) return { skipped: 'disabled' };

  const missing = [];
  if (!cfg.pageId && !cfg.formIds.length) missing.push('META_PAGE_ID');
  if (!cfg.pageToken) missing.push('META_PAGE_TOKEN');
  if (!env.BEEHIIV_API_KEY) missing.push('BEEHIIV_API_KEY');
  if (!env.BEEHIIV_PUBLICATION_ID) missing.push('BEEHIIV_PUBLICATION_ID');
  if (missing.length) {
    console.error('leads: missing config', missing.join(', '));
    return { skipped: 'missing_config', missing };
  }

  const nowSec = Math.floor(now.getTime() / 1000);
  const stored = Number(await env.CLAIMS.get(SINCE_KEY));
  // First run: start from LEADS_SINCE, else from now (don't replay history).
  const since = stored || cfg.firstSince || nowSec;

  const summary = { since: new Date(since * 1000).toISOString(), forms: 0, found: 0, added: 0, duplicate: 0, invalid: 0, failed: 0 };

  let formIds = cfg.formIds;
  if (!formIds.length) {
    const forms = await graphGet(cfg, `/${cfg.pageId}/leadgen_forms`, { fields: 'id,status', limit: '100' });
    if (!forms.ok) {
      summary.error = 'forms: ' + forms.error;
      return summary; // since unchanged: next run tries again
    }
    formIds = forms.data.map((f) => f.id);
  }
  summary.forms = formIds.length;

  const leads = [];
  for (const formId of formIds) {
    const page = await graphGet(cfg, `/${formId}/leads`, {
      fields: 'id,created_time,field_data,platform',
      filtering: JSON.stringify([{ field: 'time_created', operator: 'GREATER_THAN', value: since - OVERLAP_SECONDS }]),
      limit: '100',
    });
    if (!page.ok) {
      summary.error = `leads ${formId}: ` + page.error;
      return summary; // a form we couldn't read may hold leads older than any new `since`
    }
    leads.push(...page.data);
  }

  leads.sort((a, b) => Date.parse(a.created_time) - Date.parse(b.created_time));
  summary.found = leads.length;

  // `since` only moves past leads that are done; after the first failure it
  // stays put, so the failed lead is read again next run (lead:<id> skips the rest).
  let advanceTo = since;
  let blocked = false;
  let handled = 0;

  for (const lead of leads) {
    const created = Math.floor(Date.parse(lead.created_time) / 1000);
    const doneKey = `lead:${lead.id}`;

    if (await env.CLAIMS.get(doneKey)) {
      summary.duplicate++;
    } else {
      if (handled >= cfg.maxPerRun) { blocked = true; break; }
      handled++;
      const result = await addLead(env, cfg, lead);
      if (result === 'added' || result === 'invalid') {
        summary[result]++;
        await env.CLAIMS.put(doneKey, result, { expirationTtl: LEAD_MEMORY_TTL });
      } else {
        summary.failed++;
        blocked = true;
      }
    }
    if (!blocked) advanceTo = Math.max(advanceTo, created);
  }

  if (advanceTo > since) await env.CLAIMS.put(SINCE_KEY, String(advanceTo));
  else if (!stored) await env.CLAIMS.put(SINCE_KEY, String(since));
  return summary;
}

/** 'added' | 'invalid' (no usable email: never retried) | 'failed' (retried next run) */
async function addLead(env, cfg, lead) {
  const email = leadEmail(lead);
  if (!email) {
    console.warn('leads: no usable email on lead', lead.id);
    return 'invalid';
  }

  const base = `https://api.beehiiv.com/v2/publications/${env.BEEHIIV_PUBLICATION_ID}/subscriptions`;
  const headers = { Authorization: `Bearer ${env.BEEHIIV_API_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' };

  const res = await fetch(base, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      email,
      reactivate_existing: true,   // they just signed up again, on purpose
      send_welcome_email: false,   // the tag-triggered automation sends it
      utm_source: lead.platform === 'fb' ? 'facebook' : 'instagram',
      utm_medium: 'lead_form',
    }),
  });
  if (!res.ok) {
    console.error('leads: beehiiv create failed', res.status, (await res.text()).slice(0, 300));
    return 'failed';
  }
  const id = (await res.json())?.data?.id;
  if (!id) {
    console.error('leads: beehiiv create returned no id');
    return 'failed';
  }

  const tag = await fetch(`${base}/${id}/tags`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ tags: [cfg.tag] }),
  });
  if (!tag.ok) {
    console.error('leads: beehiiv tag failed', tag.status, (await tag.text()).slice(0, 300));
    return 'failed';
  }
  return 'added';
}

export function leadEmail(lead) {
  for (const field of lead.field_data || []) {
    if (!/e-?mail/i.test(field.name || '')) continue;
    const email = String((field.values || [])[0] || '').trim().toLowerCase();
    if (email.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(email)) return email;
  }
  return null;
}

async function graphGet(cfg, path, params) {
  const out = [];
  let url = `${cfg.graph}${path}?` + new URLSearchParams({ ...params, access_token: cfg.pageToken });
  // A few pages at most: at half-hourly polling a form never has hundreds waiting.
  for (let i = 0; i < 5 && url; i++) {
    const res = await fetch(url);
    if (!res.ok) {
      const body = await res.text();
      console.error('leads: graph error', res.status, body.slice(0, 300));
      return { ok: false, error: `HTTP ${res.status}: ${body.slice(0, 200)}` };
    }
    const json = await res.json();
    out.push(...(json.data || []));
    url = json.paging?.next || null;
  }
  return { ok: true, data: out };
}
