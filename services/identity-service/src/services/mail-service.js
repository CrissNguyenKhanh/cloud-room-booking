import nodemailer from 'nodemailer';
import { ApiError } from '../utils/errors.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Creates a password reset mailer backed by SMTP (e.g. Mailpit in local dev or production SMTP).
 * Never logs raw reset URLs or tokens. Returns `{ enabled: false }` if unconfigured.
 */
export function createPasswordResetMailer(config) {
  const smtp = config?.smtp;
  if (!smtp?.host || !smtp?.from) {
    return { enabled: false };
  }

  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: Boolean(smtp.secure),
    ...(smtp.auth ? { auth: smtp.auth } : {}),
  });

  return {
    enabled: true,
    async sendPasswordReset({ to, fullName, resetUrl, expiresInMinutes }) {
      const safeName = fullName?.trim() || 'Quý khách';
      const subject = 'CloudStay — Đặt lại mật khẩu tài khoản';
      const text = [
        `Xin chào ${safeName},`,
        '',
        'CloudStay đã tiếp nhận yêu cầu đặt lại mật khẩu cho tài khoản của bạn.',
        `Liên kết bên dưới chỉ sử dụng một lần và hết hạn sau ${expiresInMinutes} phút:`,
        resetUrl,
        '',
        'Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email này.',
        '',
        'Trân trọng,',
        'CloudStay Hotel Platform',
      ].join('\n');

      const html = `
        <div style="margin:0;padding:24px;background:#faf8f4;font-family:Arial,sans-serif;color:#142c3c;">
          <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e5dfd3;border-radius:12px;overflow:hidden;">
            <div style="background:#142c3c;color:#ffffff;padding:20px 28px;border-bottom:3px solid #c5a572;">
              <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#e7cf9e;font-weight:bold;">
                CloudStay Hospitality
              </div>
              <h2 style="margin:6px 0 0;font-size:20px;line-height:1.3;">Đặt lại mật khẩu tài khoản</h2>
            </div>
            <div style="padding:24px 28px;line-height:1.65;font-size:15px;">
              <p style="margin-top:0;">Xin chào <strong>${escapeHtml(safeName)}</strong>,</p>
              <p>Chúng tôi đã tiếp nhận yêu cầu đặt lại mật khẩu cho tài khoản CloudStay của bạn. Liên kết xác thực dưới đây chỉ có hiệu lực <strong>một lần</strong> trong vòng <strong>${expiresInMinutes} phút</strong>:</p>
              <p style="margin:24px 0;text-align:center;">
                <a href="${escapeHtml(resetUrl)}" style="display:inline-block;background:#142c3c;color:#ffffff;padding:13px 24px;border-radius:8px;text-decoration:none;font-weight:bold;">
                  Đặt lại mật khẩu ngay
                </a>
              </p>
              <p style="font-size:13px;color:#526675;">Nếu nút bấm không hoạt động, hãy sao chép liên kết sau vào trình duyệt:</p>
              <p style="font-size:12px;word-break:break-all;background:#f7f4ed;padding:10px 12px;border-radius:6px;border:1px solid #e5dfd3;color:#142c3c;">
                ${escapeHtml(resetUrl)}
              </p>
              <p style="font-size:13px;color:#627585;margin-bottom:0;">
                Vì lý do bảo mật, sau khi đặt lại mật khẩu thành công toàn bộ phiên đăng nhập cũ sẽ bị thu hồi. Nếu bạn không yêu cầu thao tác này, hãy bỏ qua email.
              </p>
            </div>
          </div>
        </div>
      `;

      try {
        await transporter.sendMail({
          from: smtp.from,
          to,
          subject,
          text,
          html,
        });
      } catch (error) {
        console.error(
          JSON.stringify({
            timestamp: new Date().toISOString(),
            service: 'identity-service',
            level: 'error',
            event: 'password_reset_email_failed',
            message: error?.message ?? 'Email delivery failed',
          }),
        );
        throw new ApiError(
          503,
          'EMAIL_DELIVERY_FAILED',
          'Không thể gửi email đặt lại mật khẩu vào lúc này. Vui lòng thử lại sau.',
        );
      }
    },
  };
}
