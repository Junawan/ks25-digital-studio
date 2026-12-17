/**
 * KS25 scheduled Excel email sender.
 * Deploy as a Web App executing as the script owner, accessible to anyone.
 * Store KS25_EMAIL_SHARED_SECRET in Script Properties before deployment.
 */
function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    var secret = PropertiesService.getScriptProperties().getProperty("KS25_EMAIL_SHARED_SECRET");
    if (!secret || payload.secret !== secret) return json_({ ok: false, error: "Unauthorized" });
    if (!payload.email || !payload.fileBase64 || !payload.filename) return json_({ ok: false, error: "Email atau lampiran tidak lengkap." });

    var bytes = Utilities.base64Decode(payload.fileBase64);
    var attachment = Utilities.newBlob(bytes, payload.mimeType || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", payload.filename);
    MailApp.sendEmail({
      to: payload.email,
      subject: payload.subject || "Laporan KS25 Digital Studio",
      body: payload.body || "File Excel terjadwal terlampir.",
      attachments: [attachment],
      name: "KS25 Digital Studio"
    });
    return json_({ ok: true });
  } catch (error) {
    return json_({ ok: false, error: String(error && error.message || error).slice(0, 300) });
  }
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

/** Run once after deploying the web app. */
function installKs25PollingTrigger() {
  ScriptApp.getProjectTriggers().filter(function (trigger) {
    return trigger.getHandlerFunction() === "pollKs25ScheduledExports";
  }).forEach(function (trigger) { ScriptApp.deleteTrigger(trigger); });
  ScriptApp.newTrigger("pollKs25ScheduledExports").timeBased().everyMinutes(5).create();
}

function pollKs25ScheduledExports() {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty("KS25_BACKEND_CRON_URL");
  var secret = props.getProperty("KS25_BACKEND_CRON_SECRET");
  if (!url || !secret) throw new Error("Set KS25_BACKEND_CRON_URL and KS25_BACKEND_CRON_SECRET in Script Properties.");
  var response = UrlFetchApp.fetch(url, {
    method: "get",
    headers: { Authorization: "Bearer " + secret },
    muteHttpExceptions: true
  });
  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300) {
    throw new Error("KS25 export poll failed: HTTP " + response.getResponseCode());
  }
}
