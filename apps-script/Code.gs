/**
 * Coffee Chat Sourcer: Gmail drafts.
 *
 * Runs in Hayden's own Google account (his @berkeley.edu Gmail) every 5 minutes. It:
 *   1. saves the emails he approved on the dashboard to his Gmail DRAFTS, with his resume attached,
 *   2. saves approved follow-ups as reply drafts in the original thread,
 *   3. checks tracked threads for what he sent and who replied, and reports that back.
 *
 * It never sends an email. Hayden proofreads each draft in Gmail and schedules it himself.
 *
 * Setup (once): see apps-script/README.md. Script properties needed:
 *   SERVER_URL      e.g. https://your-app.vercel.app
 *   API_TOKEN       the server's EXTENSION_TOKEN
 *   RESUME_FILE_ID  the Drive file id of his resume (PDF or Google Doc), optional
 */

function config_() {
  var p = PropertiesService.getScriptProperties();
  var url = (p.getProperty('SERVER_URL') || '').replace(/\/$/, '');
  var token = p.getProperty('API_TOKEN');
  if (!url || !token) throw new Error('Set SERVER_URL and API_TOKEN in Project Settings > Script properties');
  return { url: url, token: token, resume: p.getProperty('RESUME_FILE_ID') };
}

function call_(path, body) {
  var c = config_();
  var res = UrlFetchApp.fetch(c.url + path, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-api-token': c.token },
    payload: JSON.stringify(body || {}),
    muteHttpExceptions: true,
  });
  var code = res.getResponseCode();
  if (code >= 300) throw new Error(path + ' returned ' + code + ': ' + res.getContentText().slice(0, 300));
  return JSON.parse(res.getContentText());
}

/** The main job. The trigger runs this; you can also run it by hand from the editor. */
function sync() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return; // the previous run is still going
  try {
    var work = call_('/api/gmail/sync');
    var created = [];
    var resume = work.drafts.length ? resumeBlob_() : null;

    work.drafts.forEach(function (d) {
      try {
        if (d.replaceDraftId) deleteDraft_(d.replaceDraftId);
        // HTML body in Gmail's normal sans-serif text, so it looks like an email he typed.
        // A plain-text body gets hard-wrapped lines and a different font in many inboxes.
        var options = { htmlBody: htmlBody_(d.body) };
        if (resume) options.attachments = [resume.copyBlob()];
        var draft = GmailApp.createDraft(d.to, d.subject, d.body, options);
        created.push({ slug: d.slug, kind: 'email', draftId: draft.getId(), threadId: draft.getMessage().getThread().getId() });
      } catch (e) {
        created.push({ slug: d.slug, kind: 'email', error: String(e && e.message ? e.message : e) });
      }
    });

    work.followUps.forEach(function (f) {
      try {
        created.push({ slug: f.slug, kind: 'followup', n: f.n, draftId: createReplyDraft_(f) });
      } catch (e) {
        created.push({ slug: f.slug, kind: 'followup', n: f.n, error: String(e && e.message ? e.message : e) });
      }
    });

    var threads = [];
    work.track.forEach(function (t) {
      try {
        threads.push(threadStatus_(t));
      } catch (e) {
        console.warn('Could not check ' + t.slug + ': ' + e);
      }
    });

    if (created.length || threads.length) call_('/api/gmail/report', { created: created, threads: threads });
  } finally {
    lock.releaseLock();
  }
}

function resumeBlob_() {
  var id = config_().resume;
  if (!id) return null;
  var file = DriveApp.getFileById(id);
  var blob = file.getBlob(); // a Google Doc comes out as a PDF
  if (!/\.pdf$/i.test(blob.getName())) blob.setName(file.getName().replace(/\.[^.]+$/, '') + '.pdf');
  return blob;
}

function deleteDraft_(id) {
  try {
    GmailApp.getDraft(id).deleteDraft();
  } catch (e) {
    // already sent or deleted by hand
  }
}

function myAddresses_() {
  var mine = [Session.getActiveUser().getEmail()].concat(GmailApp.getAliases());
  return mine.map(function (a) { return a.toLowerCase(); });
}

function isMine_(from, mine) {
  var f = from.toLowerCase();
  return mine.some(function (a) { return f.indexOf(a) >= 0; });
}

function findThread_(t) {
  if (t.threadId) {
    try {
      var byId = GmailApp.getThreadById(t.threadId);
      if (byId) return byId;
    } catch (e) {
      // fall back to searching
    }
  }
  if (!t.email) return null;
  var q = 'to:' + t.email + ' subject:"' + String(t.subject).replace(/"/g, '') + '" newer_than:120d';
  var found = GmailApp.search(q, 0, 1);
  return found.length ? found[0] : null;
}

/** What Hayden sent in the thread and when the other person first replied. */
function threadStatus_(t) {
  var thread = findThread_(t);
  if (!thread) return { slug: t.slug, sentDates: [] };
  var mine = myAddresses_();
  var now = new Date();
  var sent = [];
  var repliedAt = null;
  thread.getMessages().forEach(function (m) {
    if (m.isDraft()) return;
    var from = m.getFrom();
    if (isMine_(from, mine)) {
      if (m.getDate() <= now) sent.push(m.getDate().toISOString());
    } else if (!/mailer-daemon|postmaster/i.test(from) && sent.length && !repliedAt) {
      repliedAt = m.getDate().toISOString();
    }
  });
  var out = { slug: t.slug, threadId: thread.getId(), sentDates: sent };
  if (repliedAt) out.repliedAt = repliedAt;
  return out;
}

/** Saves a follow-up as a reply draft in the original thread (Gmail advanced service). */
/**
 * Turns the email text into the same simple HTML Gmail writes when you type an email:
 * one <div> per line, an empty line as <div><br></div>, in Gmail's default sans-serif
 * (Arial) at normal size. The font is set explicitly because Outlook, which most banks
 * use, shows unstyled email in Times New Roman.
 */
function htmlBody_(text) {
  var esc = function (s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  };
  var lines = String(text || '').replace(/\r\n?/g, '\n').replace(/\s+$/, '').split('\n');
  var html = lines
    .map(function (l) { return l.trim() ? '<div>' + esc(l.replace(/\s+$/, '')) + '</div>' : '<div><br></div>'; })
    .join('');
  return '<div dir="ltr" style="font-family:Arial,Helvetica,sans-serif;font-size:small;color:#222222">' + html + '</div>';
}

/** Base64 for a MIME part, in 76-character lines. */
function mimeBase64_(s) {
  return Utilities.base64Encode(s, Utilities.Charset.UTF_8).replace(/(.{76})/g, '$1\r\n');
}

function createReplyDraft_(f) {
  var thread = GmailApp.getThreadById(f.threadId);
  if (!thread) throw new Error('Original thread not found');
  var messages = thread.getMessages().filter(function (m) { return !m.isDraft(); });
  if (!messages.length) throw new Error('The original email has not been sent yet');
  var last = messages[messages.length - 1];
  var messageId = last.getHeader('Message-ID');
  var subject = /^re:/i.test(f.subject) ? f.subject : 'Re: ' + f.subject;
  var boundary = 'ccs_' + Utilities.getUuid().replace(/-/g, '');

  var mime = [
    'To: ' + f.to,
    'Subject: =?UTF-8?B?' + Utilities.base64Encode(subject, Utilities.Charset.UTF_8) + '?=',
    messageId ? 'In-Reply-To: ' + messageId : null,
    messageId ? 'References: ' + messageId : null,
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="' + boundary + '"',
    '',
    '--' + boundary,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    mimeBase64_(f.body),
    '--' + boundary,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    mimeBase64_(htmlBody_(f.body)),
    '--' + boundary + '--',
  ]
    .filter(function (l) { return l !== null; })
    .join('\r\n');

  var draft = Gmail.Users.Drafts.create(
    { message: { raw: Utilities.base64EncodeWebSafe(mime, Utilities.Charset.UTF_8), threadId: f.threadId } },
    'me'
  );
  return draft.id;
}

/** Run once: checks the connection and starts the 5-minute trigger. */
function setup() {
  call_('/api/gmail/sync'); // throws with a clear message if the URL or token is wrong
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sync') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sync').timeBased().everyMinutes(5).create();
  if (config_().resume) resumeBlob_(); // asks for Drive access now rather than on the first draft
  console.log('Connected. Drafts will appear in Gmail within 5 minutes of saving them on the dashboard.');
}
