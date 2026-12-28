/**
 * The mobile app's privacy policy, served at `/privacy` (the App Store listing and the app link here).
 * Source text: blue-to-gold-mobile/docs/app-store-deployment/privacy-policy-app-only.md. Change both.
 *
 * Set this to the day the approved policy goes live, e.g. 'January 15, 2027'. While it is null the page
 * says it's a draft and asks search engines not to list it.
 */
export const PRIVACY_LAST_UPDATED: string | null = null;

export function privacyPolicyHtml(lastUpdated: string | null): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
${lastUpdated ? '' : '<meta name="robots" content="noindex">\n'}<title>Blue to Gold App Privacy Policy</title>
<style>
  :root { --bg: #fff; --text: #1c2434; --muted: #56607a; --heading: #0b2a5b; --link: #1a3fb0; }
  @media (prefers-color-scheme: dark) {
    :root { --bg: #0b1220; --text: #e4e8f1; --muted: #a5afc4; --heading: #fff; --link: #9db8ff; }
  }
  body { margin: 0; background: var(--bg); color: var(--text); font: 17px/1.6 system-ui, sans-serif;
    -webkit-text-size-adjust: 100%; overflow-wrap: break-word; }
  main { max-width: 680px; margin: 0 auto; padding: 32px 20px 64px; }
  h1, h2 { color: var(--heading); line-height: 1.25; }
  h1 { font-size: 28px; margin: 0 0 8px; }
  h2 { font-size: 20px; margin: 32px 0 8px; }
  p, ul { margin: 0 0 12px; }
  ul { padding-left: 22px; }
  a { color: var(--link); }
  address { font-style: normal; }
  .date { color: var(--muted); }
</style>
</head>
<body>
<main>
<h1>Blue to Gold App Privacy Policy</h1>
<p class="date">${lastUpdated ? `Last updated: ${lastUpdated}` : 'Draft: not in effect yet'}</p>
<p>This policy explains how Blue to Gold, LLC (“Blue to Gold”, “we”, “us”) handles information in the Blue to Gold mobile app. Our website has <a href="https://bluetogold.com/privacy-policy/">its own policy</a>.</p>

<h2>No account needed</h2>
<p>You can use the app without signing in. We don’t ask for your name, email address, agency or badge number in the app.</p>

<h2>What the app sends to us</h2>
<p>To show trainings, the app contacts our servers. They receive:</p>
<ul>
<li>your IP address and basic technical details about the request</li>
<li>the training pages you open</li>
<li>any search words and filters you use</li>
</ul>
<p>We use this to show you the right trainings and to keep the service working and secure. We don’t use it to identify you.</p>

<h2>What stays on your phone</h2>
<p>Trainings and cases you save are kept only on your phone. We don’t receive them. Remove a saved item to delete it, or delete the app to delete them all.</p>
<p>If you tap Add to calendar, the app asks for permission and adds that training to your phone’s calendar. The app doesn’t read your calendar events, and we don’t receive anything from your calendar.</p>

<h2>Videos</h2>
<p>Video pictures and videos in the app come from YouTube, a Google service. When they load, Google receives your IP address and device details, and may collect information about what you watch. We use YouTube’s privacy-enhanced player. See <a href="https://policies.google.com/privacy">Google’s privacy policy</a>.</p>

<h2>Registering for a class</h2>
<p>Register Now opens a web page inside the app: our website, or Zoom or Justia for some webinars. What you enter there is covered by the privacy policy of that website.</p>

<h2>What the app doesn’t do</h2>
<p>The app has no ads. It doesn’t track you across other companies’ apps or websites. It doesn’t ask for your location, contacts, camera, microphone or photos.</p>

<h2>Who receives information</h2>
<p>We don’t sell information collected through the app, or give it to others for marketing or advertising. We share it only:</p>
<ul>
<li>with companies that host and run our servers for us. They must protect it as this policy requires</li>
<li>when we believe it is needed to comply with the law, or to protect our or others’ rights, property or safety</li>
</ul>

<h2>How we protect it</h2>
<p>Information sent between the app and our servers is encrypted on its way.</p>

<h2>How long we keep it</h2>
<p>We keep server records only as long as we need them to run and secure the service.</p>

<h2>Your choices</h2>
<p>You can stop the app from sending information by deleting it from your device. To ask for a copy of information we hold about you, to ask us to delete it, or to withdraw a consent, email <a href="mailto:help@bluetogold.com">help@bluetogold.com</a>. We answer within 30 days. Because the app has no accounts, we may need more details from you to find it.</p>

<h2>Children</h2>
<p>The app is for law enforcement professionals. It is not meant for children under 13, and we do not knowingly collect their information.</p>

<h2>Changes</h2>
<p>If we change this policy, we will post the changes on this page and update the date at the top.</p>

<h2>Contact us</h2>
<address>
<p>Blue to Gold, LLC<br>174 E Neider Ave #212<br>Coeur d’Alene, ID 83815</p>
<p>Email: <a href="mailto:help@bluetogold.com">help@bluetogold.com</a><br>Phone: <a href="tel:+18885797796">888-579-7796</a> (Monday to Friday, 5am–5pm Pacific)</p>
</address>
</main>
</body>
</html>
`;
}
