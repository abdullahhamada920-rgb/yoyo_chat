YoYo Chat - النسخة الكاملة v2
==============================

اللي في النسخة دي:
- تسجيل دخول وإنشاء حساب
- لكل مستخدم @yoyo_الاسم
- QR خاص بكل مستخدم
- صورة بروفايل
- بحث عن الأصدقاء
- طلبات صداقة قبول ورفض
- شات مع الأصدقاء بس
- PWA تتثبت على الموبايل

قبل الرفع:
1) افتح wrangler.toml وحط database_id بتاع الداتا بيس بتاعتك مكان PUT-YOUR-D1-DATABASE-ID-HERE.
   أو انسخ ملف wrangler.toml القديم اللي على GitHub وحطه مكان اللي في النسخة دي.
2) لو الداتا بيس موجودة أصلاً من النسخة القديمة، شغل أوامر update-v2.sql مرة واحدة في D1 Console.
   لو أول أمر طلع duplicate column name: avatar، ده معناه العمود موجود، كمل باقي الأوامر.
3) لو بتبدأ من الصفر خالص، شغل schema.sql بدل update-v2.sql.
4) ارفع فولدر yoyo-chat-full على GitHub مكان القديم.
5) في Cloudflare خلي Root directory = /yoyo-chat-full
   و Deploy command = npx wrangler deploy

شكل الفولدر الصح:
yoyo-chat-full/
  worker.js
  wrangler.toml
  schema.sql
  update-v2.sql
  public/
    index.html
    login.html
    chat.html
    style.css
    script.js
    manifest.json
    sw.js
    yoyo.png
