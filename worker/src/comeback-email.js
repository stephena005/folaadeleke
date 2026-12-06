// The abandoned checkout offer email. Built in the Worker rather than in
// Beehiiv or Shopify Email because every send carries its own code, its
// own deadline and the customer's own checkout link.
//
// Follows design.md §9: 560px card on #faf9f7, Courier for furniture,
// Helvetica/Arial body at 16px/1.65, one inverted band, footer on #f2f0ed,
// MSO fallback on the CTA, no web fonts, real deadline stated.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** "14:07 on Sunday 6 December" in UK time. */
export function formatDeadline(date) {
  const tz = 'Europe/London';
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(date);
  return `${time} on ${day.replace(',', '')}`;
}

/** Shopify CDN images take a width parameter; never send a master. */
function sized(url, width) {
  if (!url) return null;
  try { const u = new URL(url); u.searchParams.set('width', String(width)); return u.toString(); } catch { return null; }
}

/**
 * @param {object} o
 * @param {string} o.code
 * @param {Date}   o.endsAt
 * @param {string} o.ctaUrl          discount + checkout recovery link
 * @param {string} o.unsubscribeUrl  Shopify's marketing unsubscribe link
 * @param {string} [o.firstName]
 * @param {{title:string,imageUrl?:string,handle?:string}[]} o.prints  print lines from the checkout
 * @param {number} o.percent
 */
export function buildComebackEmail(o) {
  const deadline = formatDeadline(o.endsAt);
  const lead = o.prints[0];
  const others = o.prints.length - 1;
  const what = others > 0 ? `${lead.title} and ${others} other print${others > 1 ? 's' : ''}` : lead.title;
  const hello = o.firstName ? `${o.firstName}, you` : 'You';
  const hero = sized(lead.imageUrl, 1120);

  const subject = `Still yours: ${o.percent}% off your prints until ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'long' }).format(o.endsAt)}`;
  const preheader = `Your basket is saved as you left it, with ${o.percent}% off the prints in it until ${deadline}.`;

  const text = [
    `${hello} left ${what} at checkout. Your basket is saved exactly as you left it.`,
    '',
    `Here is ${o.percent}% off the prints in it. The code is yours alone:`,
    '',
    `    ${o.code}`,
    '',
    `One use, prints only, and it can't be combined with any other offer. Valid until ${deadline} (UK time).`,
    '',
    `Complete your order: ${o.ctaUrl}`,
    '',
    '— Fola',
    '',
    '--',
    'Fola Adeleke®',
    'You are receiving this because you agreed to emails at checkout on shop.folaadeleke.com.',
    `Unsubscribe: ${o.unsubscribeUrl}`,
  ].join('\n');

  const html = `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${esc(subject)}</title>
<style type="text/css">
  body { margin:0; padding:0; -webkit-text-size-adjust:100%; }
  img { border:0; outline:none; text-decoration:none; }
  @media only screen and (max-width:620px) {
    .card { width:100% !important; }
    .mobile-padding { padding-left:24px !important; padding-right:24px !important; }
    .headline { font-size:26px !important; }
  }
</style>
</head>
<body style="margin:0; padding:0; background-color:#faf9f7;">
  <div style="display:none; max-height:0; overflow:hidden; mso-hide:all;">${esc(preheader)}</div>
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color:#faf9f7;">
    <tr>
      <td align="center" style="padding:32px 0;">
        <table role="presentation" class="card" border="0" cellpadding="0" cellspacing="0" width="560" style="width:560px; background-color:#ffffff; border:1px solid #e4e4e4;">

          <!-- HEADER -->
          <tr>
            <td class="mobile-padding" style="padding:24px 32px; border-bottom:1px solid #111111;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%"><tr>
                <td align="left" style="font-family:'Courier New',Courier,monospace; font-size:13px; letter-spacing:0.26em; text-transform:uppercase; color:#111111;">
                  <a href="https://folaadeleke.com" style="color:#111111; text-decoration:none;">Fola Adeleke&reg;</a>
                </td>
                <td align="right" style="font-family:'Courier New',Courier,monospace; font-size:11px; letter-spacing:0.3em; text-transform:uppercase; color:#6f6f6f;">
                  Your basket
                </td>
              </tr></table>
            </td>
          </tr>
${hero ? `
          <!-- HERO -->
          <tr>
            <td style="padding:0;">
              <a href="${esc(o.ctaUrl)}" style="text-decoration:none;">
                <img src="${esc(hero)}" alt="${esc(lead.title)} &#8212; fine art print by Fola Adeleke" width="560" style="display:block; width:100%; height:auto;" />
              </a>
            </td>
          </tr>
          <tr>
            <td class="mobile-padding" style="padding:12px 32px; border-bottom:1px solid #dcdcdc;">
              <p style="margin:0; font-family:'Courier New',Courier,monospace; font-size:11px; letter-spacing:0.16em; text-transform:uppercase; color:#111111;">${esc(lead.title)}</p>
            </td>
          </tr>
` : ''}
          <!-- HEADLINE + INTRO -->
          <tr>
            <td class="mobile-padding" style="padding:40px 32px 0;">
              <p class="headline" style="margin:0 0 20px; font-family:'Courier New',Courier,monospace; font-size:34px; letter-spacing:0.16em; text-transform:uppercase; line-height:1.25; color:#111111;">
                Still yours
              </p>
              <p style="margin:0; font-family:Helvetica,Arial,sans-serif; font-size:16px; line-height:1.65; color:#111111;">
                ${esc(hello)} left <strong>${esc(what)}</strong> at checkout. Your basket is saved exactly as you left it.
              </p>
            </td>
          </tr>

          <!-- INVERTED OFFER BAND -->
          <tr>
            <td style="padding:40px 0 0;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color:#000000;">
                <tr>
                  <td class="mobile-padding" align="center" style="padding:44px 32px;">
                    <p style="margin:0 0 16px; font-family:'Courier New',Courier,monospace; font-size:11px; letter-spacing:0.3em; text-transform:uppercase; color:#9a9a9a;">
                      Yours alone
                    </p>
                    <p style="margin:0 0 18px; font-family:'Courier New',Courier,monospace; font-size:30px; letter-spacing:0.1em; text-transform:uppercase; line-height:1.3; color:#ffffff;">
                      ${o.percent}% Off<br />Your Prints
                    </p>
                    <p style="margin:0 0 22px; font-family:'Courier New',Courier,monospace; font-size:18px; letter-spacing:0.18em; color:#ffffff; border:1px solid #ffffff; display:inline-block; padding:10px 18px;">
                      ${esc(o.code)}
                    </p>
                    <p style="margin:0 0 30px; font-family:Helvetica,Arial,sans-serif; font-size:15px; line-height:1.65; color:#c9c9c9;">
                      One use, prints only, and it can&rsquo;t be combined with any other offer. Valid until ${esc(deadline)} (UK time).
                    </p>
                    <!--[if mso]>
                    <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word"
                      href="${esc(o.ctaUrl)}"
                      style="height:50px; v-text-anchor:middle; width:300px;"
                      arcsize="0%" strokecolor="#ffffff" fillcolor="#ffffff">
                      <w:anchorlock/>
                      <center style="color:#000000; font-family:'Courier New',Courier,monospace; font-size:13px; letter-spacing:0.18em;">
                        COMPLETE YOUR ORDER
                      </center>
                    </v:roundrect>
                    <![endif]-->
                    <!--[if !mso]><!-->
                    <a href="${esc(o.ctaUrl)}"
                      style="display:inline-block; background-color:#ffffff; color:#000000; font-family:'Courier New',Courier,monospace; font-size:13px; letter-spacing:0.18em; text-transform:uppercase; text-decoration:none; padding:17px 40px; border:1px solid #ffffff;">
                      Complete Your Order &rarr;
                    </a>
                    <!--<![endif]-->
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- SIGN-OFF -->
          <tr>
            <td class="mobile-padding" style="padding:40px 32px;">
              <p style="margin:0; font-family:'Courier New',Courier,monospace; font-size:14px; letter-spacing:0.18em; color:#111111;">
                &mdash; Fola
              </p>
            </td>
          </tr>

          <!-- FOOTER -->
          <tr>
            <td class="mobile-padding" style="padding:26px 32px; background-color:#f2f0ed; border-top:1px solid #dcdcdc;">
              <p style="margin:0 0 10px; font-family:'Courier New',Courier,monospace; font-size:11px; letter-spacing:0.26em; text-transform:uppercase; color:#111111;">
                Fola Adeleke&reg;
              </p>
              <p style="margin:0; font-family:'Courier New',Courier,monospace; font-size:11px; letter-spacing:0.03em; color:#666666; line-height:1.9;">
                You&rsquo;re receiving this because you agreed to emails at checkout on
                <a href="https://shop.folaadeleke.com" style="color:#111111; text-decoration:underline;">shop.folaadeleke.com</a>.<br />
                <a href="${esc(o.unsubscribeUrl)}" style="color:#111111; text-decoration:underline;">Unsubscribe</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, preheader, html, text };
}
