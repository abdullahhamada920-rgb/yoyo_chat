YoYo Chat - النسخة الكاملة الأخيرة

امسح فولدر yoyo-chat-full الملخبط اللي على جهازك، وفك ضغط الزِب ده مكانه.
متسمحش الريبو على GitHub ولا الداتا بيس yoyo على Cloudflare.

الشكل الصح:
yoyo-chat-full/
  worker.js
  wrangler.toml
  schema.sql
  public/
    chat.html
    index.html
    login.html
    manifest.json
    profile.html
    script.js
    style.css
    sw.js
    yoyo.png

الرفع على GitHub:
1) worker.js يترفع جوّه yoyo-chat-full برّه public.
2) التسعة اللي جوّه public يترفعوا جوّه public.
3) wrangler.toml جاهز على database_name = "yoyo" وdatabase_id بتاعك، متغيروش.

بعد الرفع والـ build ما يخلص:
افتح YoYo على الموبايل > profile > فعّل الإشعارات.
