# CrossFormat Tool

แปลงไฟล์ Excel ทะเบียนร้านค้า (KBank Register MID) เป็น .txt แบบ pipe-delimited พร้อมตรวจโครงสร้าง
และสร้างสคริปต์ deploy ขึ้น SFTP — เครื่องมือชั่วคราวระหว่างรอ Ops ขึ้นระบบส่วนกลาง

ค่าเชื่อมต่อ prod ไม่อยู่ในหน้าเว็บ: สคริปต์ที่ generate จะอ่านจาก `~/.crossformat.conf`
(ดูตัวอย่างที่ `crossformat.conf.example`, ขอไฟล์จริงจากทีม)
