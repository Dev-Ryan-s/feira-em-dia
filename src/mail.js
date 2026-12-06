let Resend;
try {
    Resend = require("resend").Resend;
} catch {
    Resend = null;
}

async function sendEmail({ to, subject, text, html }) {
    if (process.env.EMAIL_MODE === "console" && process.env.NODE_ENV !== "production") {
        return { mocked: true };
    }
    if (process.env.EMAIL_MODE !== "api" ||
        !process.env.RESEND_API_KEY ||
        !process.env.EMAIL_FROM ||
        !Resend) {
        throw new Error("Servico de e-mail nao configurado.");
    }
    const resend = new Resend(process.env.RESEND_API_KEY);
    const result = await resend.emails.send({
        from: process.env.EMAIL_FROM,
        to: [to],
        subject,
        text,
        ...(html ? { html } : {})
    });
    if (result.error) throw new Error("Falha no envio de e-mail.");
    return result;
}

function isEmailDeliveryAvailable() {
    if (process.env.NODE_ENV !== "production" && process.env.EMAIL_MODE === "console") {
        return true;
    }
    return process.env.EMAIL_MODE === "api" &&
        Boolean(process.env.RESEND_API_KEY) &&
        Boolean(process.env.EMAIL_FROM) &&
        Boolean(Resend);
}

module.exports = { sendEmail, isEmailDeliveryAvailable };
