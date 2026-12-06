// The welcome-code expiry reminder. Same furniture as the abandoned checkout
// email (design.md §9): 560px card on #faf9f7, Courier for furniture,
// Helvetica/Arial body, one inverted band, footer on #f2f0ed, real deadline.

import { esc, formatDeadline } from './comeback-email.js';

/**
 * @param {object} o
 * @param {string} o.code
 * @param {Date}   o.endsAt
 * @param {string} o.ctaUrl          storefront /discount/CODE link
 * @param {string} o.unsubscribeUrl  the Worker's /unsubscribe link
 * @param {number} o.percent
 */
export function buildReminderEmail(o) {
  const deadline = formatDeadline(o.endsAt);
  const time = deadline.split(' on ')[0];

  const subject = `Your ${o.percent}% off ends at ${time}`;
  const preheader = `Your subscriber code is still unused. It expires at ${deadline} (UK time).`;

  const text = [
    `Your subscriber code is still unused, and it expires at ${deadline} (UK time).`,
    '',
    `    ${o.code}`,
    '',
    `${o.percent}% off, one use. After ${time} it is gone for good: we don't reissue welcome codes.`,
    '',
    `Use it now: ${o.ctaUrl}`,
    '',
    '— Fola',
    '',
    '--',
    'Fola Adeleke®',
    'You are receiving this because you claimed a subscriber code at folaadeleke.com.',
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
                  Last call
                </td>
              </tr></table>
            </td>
          </tr>

          <!-- HEADLINE + INTRO -->
          <tr>
            <td class="mobile-padding" style="padding:40px 32px 0;">
              <p class="headline" style="margin:0 0 20px; font-family:'Courier New',Courier,monospace; font-size:34px; letter-spacing:0.16em; text-transform:uppercase; line-height:1.25; color:#111111;">
                Ends at ${esc(time)}
              </p>
              <p style="margin:0; font-family:Helvetica,Arial,sans-serif; font-size:16px; line-height:1.65; color:#111111;">
                Your subscriber code is still unused. After ${esc(time)} it is gone for good: we don&rsquo;t reissue welcome codes.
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
                      Your code
                    </p>
                    <p style="margin:0 0 18px; font-family:'Courier New',Courier,monospace; font-size:30px; letter-spacing:0.1em; text-transform:uppercase; line-height:1.3; color:#ffffff;">
                      ${o.percent}% Off
                    </p>
                    <p style="margin:0 0 22px; font-family:'Courier New',Courier,monospace; font-size:18px; letter-spacing:0.18em; color:#ffffff; border:1px solid #ffffff; display:inline-block; padding:10px 18px;">
                      ${esc(o.code)}
                    </p>
                    <p style="margin:0 0 30px; font-family:Helvetica,Arial,sans-serif; font-size:15px; line-height:1.65; color:#c9c9c9;">
                      One use. Valid until ${esc(deadline)} (UK time).
                    </p>
                    <!--[if mso]>
                    <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word"
                      href="${esc(o.ctaUrl)}"
                      style="height:50px; v-text-anchor:middle; width:300px;"
                      arcsize="0%" strokecolor="#ffffff" fillcolor="#ffffff">
                      <w:anchorlock/>
                      <center style="color:#000000; font-family:'Courier New',Courier,monospace; font-size:13px; letter-spacing:0.18em;">
                        USE IT NOW
                      </center>
                    </v:roundrect>
                    <![endif]-->
                    <!--[if !mso]><!-->
                    <a href="${esc(o.ctaUrl)}"
                      style="display:inline-block; background-color:#ffffff; color:#000000; font-family:'Courier New',Courier,monospace; font-size:13px; letter-spacing:0.18em; text-transform:uppercase; text-decoration:none; padding:17px 40px; border:1px solid #ffffff;">
                      Use It Now &rarr;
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
                You&rsquo;re receiving this because you claimed a subscriber code at
                <a href="https://folaadeleke.com" style="color:#111111; text-decoration:underline;">folaadeleke.com</a>.<br />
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
