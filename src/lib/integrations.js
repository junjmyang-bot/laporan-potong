function normalizeErrorMessage(error, fallback) {
  if (!error) return fallback;
  if (typeof error === "string") return error;
  if (error.message) return error.message;
  return fallback;
}

async function telegramApi(botToken, method, payload) {
  const url = `https://api.telegram.org/bot${botToken}/${method}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || !json.ok) {
    const desc = json.description || `Telegram API error (${response.status})`;
    throw new Error(desc);
  }
  return json.result;
}

async function sendTelegramReport({
  botToken,
  chatId,
  textParts,
  rootMessageId
}) {
  if (!botToken || !chatId) {
    return {
      ok: false,
      skipped: true,
      reason: "Telegram credentials missing"
    };
  }
  if (!Array.isArray(textParts) || textParts.length === 0) {
    return { ok: false, skipped: true, reason: "No message parts to send" };
  }

  let workingRoot = rootMessageId || null;
  const messageIds = [];
  let edited = false;
  let fallbackToSend = false;

  if (workingRoot) {
    try {
      await telegramApi(botToken, "editMessageText", {
        chat_id: chatId,
        message_id: workingRoot,
        text: textParts[0]
      });
      edited = true;
      messageIds.push(workingRoot);
    } catch (_) {
      fallbackToSend = true;
    }
  } else {
    fallbackToSend = true;
  }

  if (fallbackToSend) {
    const sent = await telegramApi(botToken, "sendMessage", {
      chat_id: chatId,
      text: textParts[0]
    });
    workingRoot = sent.message_id;
    messageIds.push(sent.message_id);
  }

  for (let i = 1; i < textParts.length; i += 1) {
    const sent = await telegramApi(botToken, "sendMessage", {
      chat_id: chatId,
      text: textParts[i]
    });
    messageIds.push(sent.message_id);
  }

  return {
    ok: true,
    skipped: false,
    edited,
    rootMessageId: workingRoot,
    messageIds
  };
}

async function appendSheetsBackup({
  webhookUrl,
  idempotencyKey,
  reportType,
  teamId,
  workDate,
  payload
}) {
  if (!webhookUrl) {
    return { ok: false, skipped: true, reason: "Sheets webhook URL missing" };
  }
  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      idempotencyKey,
      reportType,
      teamId,
      workDate,
      submittedAtSystem: new Date().toISOString(),
      payload
    })
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(text || `Sheets webhook error (${response.status})`);
  }

  return { ok: true, skipped: false };
}

module.exports = {
  appendSheetsBackup,
  normalizeErrorMessage,
  sendTelegramReport
};
