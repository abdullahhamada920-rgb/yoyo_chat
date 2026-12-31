-- شغل الأوامر دي مرة واحدة لو الداتا بيس موجودة أصلاً من النسخة القديمة
-- لو أول أمر طلع duplicate column name: avatar، كمل اللي بعده عادي
ALTER TABLE users ADD COLUMN avatar TEXT;
CREATE TABLE IF NOT EXISTS friend_requests(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 sender_id INTEGER NOT NULL,
 receiver_id INTEGER NOT NULL,
 status TEXT DEFAULT 'pending',
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(sender_id,receiver_id)
);
CREATE TABLE IF NOT EXISTS friends(
 user_id INTEGER NOT NULL,
 friend_id INTEGER NOT NULL,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(user_id,friend_id)
);
