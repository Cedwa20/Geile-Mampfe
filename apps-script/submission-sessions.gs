// In Code.gs: bisherigen doPost durch diesen Block ersetzen.
const SUBMISSION_SESSION_TTL = 7 * 24 * 60 * 60 * 1000;
const SUBMISSION_SESSION_PREFIX = 'submission_session_v1_';

function doPost(e) {
  const params = (e && e.parameter) || {};
  let result;

  try {
    switch (params.action) {
      case 'submissionStatus':
        result = submissionStatusWithFolder_(params.adminCode);
        break;
      case 'submissionLogin':
        result = submissionStatusWithFolder_(params.adminCode);
        Object.assign(result, createSubmissionSession_(params.adminCode));
        break;
      case 'submissionSessionStatus': {
        const session = findSubmissionSession_(params.sessionToken);
        result = submissionStatusWithFolder_(session.adminCode);
        break;
      }
      case 'submissionLogout': {
        const session = findSubmissionSession_(params.sessionToken);
        session.properties.deleteProperty(session.key);
        result = { success: true };
        break;
      }
      default:
        result = { success: false, error: 'invalid_request' };
    }
  } catch (error) {
    result = {
      success: false,
      error: error.message === 'Zugriff verweigert.' ? 'access_denied' : 'status_unavailable'
    };
  }

  return ContentService.createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

function submissionStatusWithFolder_(adminCode) {
  const result = getSubmissionStatus(adminCode);
  result.folderUrl = 'https://drive.google.com/drive/folders/' +
    encodeURIComponent(CONFIG.PENDING_FOLDER_ID);
  return result;
}

function submissionSessionKey_(token, adminCode) {
  const bytes = Utilities.computeHmacSha256Signature(token, adminCode, Utilities.Charset.UTF_8);
  return SUBMISSION_SESSION_PREFIX + Utilities.base64EncodeWebSafe(bytes);
}

function createSubmissionSession_(adminCode) {
  const properties = PropertiesService.getScriptProperties();
  const token = Utilities.getUuid() + Utilities.getUuid();
  const now = Date.now();
  const expiresAt = now + SUBMISSION_SESSION_TTL;
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const sessions = Object.entries(properties.getProperties())
      .filter(([key]) => key.startsWith(SUBMISSION_SESSION_PREFIX))
      .sort((left, right) => Number(right[1]) - Number(left[1]));
    for (const [index, [key, expires]] of sessions.entries()) {
      if (index >= 9 || Number(expires) <= now) properties.deleteProperty(key);
    }
    properties.setProperty(submissionSessionKey_(token, adminCode), String(expiresAt));
  } finally {
    lock.releaseLock();
  }
  return { sessionToken: token, expiresAt };
}

function findSubmissionSession_(token) {
  const properties = PropertiesService.getScriptProperties();
  const adminCode = properties.getProperty('ADMIN_CODE');
  if (!adminCode || !/^[0-9a-f-]{72}$/i.test(token || '')) {
    throw new Error('Zugriff verweigert.');
  }
  const key = submissionSessionKey_(token, adminCode);
  if (!(Number(properties.getProperty(key)) > Date.now())) {
    throw new Error('Zugriff verweigert.');
  }
  return { properties, key, adminCode };
}
