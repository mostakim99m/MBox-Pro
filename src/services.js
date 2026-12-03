// Catalog of apps that can be added to MBox Pro.
// Every entry is the service's own official web client, loaded as-is.
// `short` + `color` are shown until the site's own favicon arrives.

const CATALOG = [
  // ── Messaging ───────────────────────────────────────────────
  { type: 'whatsapp', popular: true,  name: 'WhatsApp',        group: 'Messaging', short: 'WA',  color: '#15803D', url: 'https://web.whatsapp.com/', login: 'Scan the QR code: phone › WhatsApp › Linked devices › Link a device.' },
  { type: 'messenger', popular: true, name: 'Messenger',       group: 'Messaging', short: 'M',   color: '#1D4ED8', url: 'https://www.messenger.com/', login: 'Sign in with your Facebook / Messenger account.' },
  { type: 'imo', popular: true,       name: 'imo',             group: 'Messaging', short: 'imo', color: '#0E7490', url: 'https://web.imo.im/', login: 'Scan the QR code with the imo app, or sign in with your phone number.' },
  { type: 'telegram', popular: true,  name: 'Telegram',        group: 'Messaging', short: 'TG',  color: '#0369A1', url: 'https://web.telegram.org/a/', login: 'Scan the QR code from Telegram › Settings › Devices, or use your phone number.' },
  { type: 'teams', popular: true,     name: 'Microsoft Teams (Skype)', group: 'Messaging', short: 'T', color: '#5B21B6', url: 'https://teams.live.com/v2/', login: 'Skype was retired in May 2025 — sign in with the same Microsoft account you used for Skype.' },
  { type: 'gmessages', name: 'Google Messages', group: 'Messaging', short: 'GM',  color: '#1E40AF', url: 'https://messages.google.com/web/', login: 'Scan the QR code from Messages on your Android phone › Device pairing.' },
  { type: 'discord', popular: true,   name: 'Discord',         group: 'Messaging', short: 'D',   color: '#4338CA', url: 'https://discord.com/app', login: 'Sign in with your Discord account or scan the QR code.' },
  { type: 'snapchat',  name: 'Snapchat',        group: 'Messaging', short: 'SC',  color: '#A16207', url: 'https://web.snapchat.com/', login: 'Sign in, then approve the login on your phone.' },

  // ── Social ──────────────────────────────────────────────────
  { type: 'facebook', popular: true,  name: 'Facebook',        group: 'Social', short: 'f',   color: '#1E3A8A', url: 'https://www.facebook.com/', login: 'Sign in with your Facebook account.' },
  { type: 'instagram', popular: true, name: 'Instagram',       group: 'Social', short: 'IG',  color: '#BE185D', url: 'https://www.instagram.com/direct/inbox/', login: 'Sign in with your Instagram account. Opens on your DMs.' },
  { type: 'x',         name: 'X (Twitter)',     group: 'Social', short: 'X',   color: '#111827', url: 'https://x.com/messages', login: 'Sign in with your X account. Opens on your messages.' },
  { type: 'linkedin',  name: 'LinkedIn',        group: 'Social', short: 'in',  color: '#075985', url: 'https://www.linkedin.com/messaging/', login: 'Sign in with your LinkedIn account. Opens on messaging.' },
  { type: 'tiktok',    name: 'TikTok',          group: 'Social', short: 'TT',  color: '#18181B', url: 'https://www.tiktok.com/messages', login: 'Sign in with your TikTok account (email / phone / QR).' },
  { type: 'threads',   name: 'Threads',         group: 'Social', short: '@',   color: '#27272A', url: 'https://www.threads.com/', login: 'Sign in with your Instagram account.' },
  { type: 'reddit',    name: 'Reddit',          group: 'Social', short: 'R',   color: '#C2410C', url: 'https://www.reddit.com/chat/', login: 'Sign in with your Reddit account. Opens on chat.' },
  { type: 'pinterest', name: 'Pinterest',       group: 'Social', short: 'P',   color: '#B91C1C', url: 'https://www.pinterest.com/', login: 'Sign in with your Pinterest account.' },

  // ── Work ────────────────────────────────────────────────────
  { type: 'slack',     name: 'Slack',           group: 'Work', short: 'S',   color: '#6B21A8', url: 'https://app.slack.com/client', login: 'Sign in to your Slack workspace.' },
  { type: 'teamswork', name: 'Teams (work / school)', group: 'Work', short: 'TW', color: '#4C1D95', url: 'https://teams.microsoft.com/v2/', login: 'Sign in with your work or school Microsoft account.' },
  { type: 'outlook',   name: 'Outlook',         group: 'Work', short: 'O',   color: '#0C4A6E', url: 'https://outlook.live.com/mail/', login: 'Sign in with your Microsoft account.' },

  // ── Anything else ───────────────────────────────────────────
  { type: 'custom',    name: 'Custom web app',  group: 'Other', short: '+',   color: '#374151', url: '', login: 'Any website that has a web version — paste its address.' },
];

// Popups that must stay inside the app (sign-in windows) instead of opening the browser.
const AUTH_HOSTS = [
  'login.microsoftonline.com', 'login.live.com', 'login.microsoft.com', 'account.live.com',
  'facebook.com', 'www.facebook.com', 'm.facebook.com', 'messenger.com', 'www.messenger.com',
  'accounts.snapchat.com', 'discord.com', 'slack.com', 'app.slack.com', 'x.com', 'twitter.com',
  'www.instagram.com', 'instagram.com', 'www.linkedin.com', 'www.tiktok.com', 'www.reddit.com',
  'teams.live.com', 'teams.microsoft.com', 'teams.cloud.microsoft',
];

function byType(type) {
  return CATALOG.find((c) => c.type === type) || CATALOG.find((c) => c.type === 'custom');
}

module.exports = { CATALOG, AUTH_HOSTS, byType };
