# Backend Deployment & Security Blueprint (PostgreSQL/PostGIS + Redis + JWT)

این پوشه اسکلت کامل استقرار دیتابیس چندشهری (`tenant_id` + `RLS`)، ابطال نشست‌ها (`Redis`) و احراز هویت امضاشده (`HS256 JWT` + کوکی `HttpOnly`) را فراهم می‌کند.

## ۱. اجرای سریع با Docker Compose (PostGIS + Redis + API)
```bash
cp backend/.env.example backend/.env
# مقدارهای JWT_SECRET و POSTGRES_PASSWORD را تغییر دهید
docker compose -f backend/docker-compose.yml up -d
```

## ۲. اجرای محلی بدون Docker (حافظه موقت برای تست)
```bash
node backend/server.mjs
```

### اندپوینت‌های اصلی (`backend/server.mjs`)
- `GET /health` — بررسی سلامت سرویس
- `POST /api/auth/login` — ورود با کنترل نشست هم‌زمان (`409` یا `kick_oldest`)، صدور **JWT (`aud: org_portal | super_admin`)** و کوکی **`HttpOnly`**
- `POST /api/auth/logout` — ابطال `sessionId`، پاک‌کردن کوکی و ثبت رویداد `auth.logout`
- `POST /api/auth/forgot-password` و `POST /api/auth/reset-password` — بازیابی رمز یک‌بارمصرف `OTP` و قطع تمام نشست‌های قبلی
- `GET / PATCH /api/admin/policies` — مدیریت زنده `Rate Limit` (پیش‌فرض ۳۰ گزارش/ساعت)، تخفیف دانشگاهی و مالیات
- `GET / POST /api/crashes` — ثبت و پایش تصادفات با اعمال سقف ساعتی `429`
- `GET /api/anpr/summary` و `GET / POST /api/anpr/cases` — دسترسی صرفاً برای `control_center | police`
- `GET / POST /api/payments` — دفتر مالی پرداخت/تمدید مجوزها به تفکیک شهر
- `GET /api/licensing/state`، `POST /api/licensing/users`، `PATCH /api/licensing/users/:id` — سهمیه صندلی و مدیریت کاربران
- `GET /api/audit-logs` و `POST /api/audit-logs/:id/remediate` — لاگ‌های ممیزی کامل و اقدام مستقیم

## ۳. اصول امنیتی محیط عملیاتی (`NODE_ENV=production`)
- مقدار **`ALLOW_DEV_HEADERS=false`** قرار می‌گیرد تا صرفاً توکن امضاشده `JWT` (هدر `Authorization: Bearer ...` یا کوکی `HttpOnly mt_session`) پذیرفته شود.
- تفکیک مخاطب توکن (`aud`): توکن‌های `public_guest` اجازه دسترسی به `/api/admin/*`، `/api/anpr/*` یا `/api/licensing/*` ندارند.
- در `PostgreSQL`، هر تراکنش با `SET LOCAL app.tenant_id` و `SET LOCAL app.role_id` اجرا می‌شود و جدول `anpr_audit_log` با تریگر `trg_anpr_audit_immutable` غیرقابل تغییر است.
