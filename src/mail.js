let Resend;
try {
    Resend = require("resend").Resend;
} catch {
    Resend = null;
}

async function sendEmail({ to, subject, text, html }) {
    if (process.env.EMAIL_MODE === "console") {
        return { mocked: true };
    }
    if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
        throw new Error("Servico de e-mail nao configurado.");
    }
    if (!Resend) throw new Error("Servico de e-mail indisponivel.");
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

module.exports = { sendEmail };
