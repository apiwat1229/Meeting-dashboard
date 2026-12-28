# IT Dashboard

Dashboard สำหรับสรุปสถานะโปรเจกต์ ประเด็นเร่งด่วน และกิจกรรมของทีม โดยใช้ Next.js, TypeScript, Tailwind CSS, PostgreSQL และ Drizzle ORM พร้อม Theme กลางที่บันทึกในฐานข้อมูล

## เริ่มพัฒนาในเครื่อง

ต้องมี Docker Desktop และ Docker Compose

```powershell
docker compose -f compose.dev.yaml up --build
```

เปิด `http://localhost:3000` ข้อมูลตัวอย่างจะถูกสร้างให้อัตโนมัติในฐานข้อมูลพัฒนา PostgreSQL เก็บข้อมูลใน named volume และเปิดให้เครื่องนี้เชื่อมต่อผ่าน `127.0.0.1:5437` สำหรับกรณีรัน Next.js ด้วย `npm run dev` นอก Docker

การเปิดใช้ล็อกอินในเครื่อง ให้ตั้ง `DASHBOARD_SESSION_SECRET` แบบสุ่มอย่างน้อย 32 ตัวอักษรใน `.env.local` แล้วสร้างผู้ดูแลครั้งแรกโดยกำหนด `INITIAL_ADMIN_PASSWORD` ชั่วคราวให้ process ที่รัน `npm run db:bootstrap-admin` สคริปต์อ่าน `DATABASE_URL` จาก `.env.local` ได้เมื่อรันบนเครื่อง และจาก environment ของ container เมื่อรันผ่าน Docker ผู้ใช้และรหัสผ่านจะถูกเก็บในฐานข้อมูล โดยรหัสผ่านบันทึกเป็น scrypt hash หากต้องการตั้งรหัสผ่านผู้ดูแลใหม่ ให้รันคำสั่ง bootstrap ซ้ำด้วยรหัสผ่านใหม่

หยุด container ด้วย `Ctrl+C` แล้วสั่ง `docker compose -f compose.dev.yaml down` ได้ ข้อมูลฐานข้อมูลยังอยู่ใน volume เดิม หากต้องการลบฐานข้อมูลพัฒนาทิ้งทั้งหมด ให้ใช้ `docker compose -f compose.dev.yaml down -v`

## เตรียม deploy บน Docker Server

1. คัดลอก `.env.production.example` เป็น `.env.production` แล้วตั้งรหัสผ่าน PostgreSQL ที่เดายาก โดยให้ค่าใน `DATABASE_URL` ตรงกับ `POSTGRES_USER`, `POSTGRES_PASSWORD` และ `POSTGRES_DB` ตั้ง `DASHBOARD_SESSION_SECRET` ให้สุ่มอย่างน้อย 32 ตัวอักษรด้วย
2. ส่ง source code ไปยัง Docker Server แล้วรันคำสั่งนี้สำหรับการติดตั้งครั้งแรก:

```sh
docker compose --env-file .env.production up -d --build
```

Compose จะ build production image, รอ PostgreSQL พร้อมใช้งาน, ใช้ migration ที่ยังไม่เคยรัน และเริ่ม Next.js จาก standalone build หน้า Dashboard อ่านข้อมูลโปรเจกต์ งานย่อย กิจกรรม และสถานะระบบจาก PostgreSQL ผ่าน Drizzle ORM

หลังเริ่มระบบครั้งแรก ให้กำหนด `INITIAL_ADMIN_PASSWORD` ชั่วคราวใน shell แล้วส่งให้คำสั่ง `docker compose --env-file .env.production exec -e INITIAL_ADMIN_PASSWORD app npm run db:bootstrap-admin` ก่อนเข้าใช้งาน หน้า Dashboard จึงจะเปิดให้ล็อกอินได้ บัญชีเริ่มต้นจะอยู่ในแผนก IT และผู้ดูแลสามารถเพิ่มผู้ใช้กับแผนกอื่นได้จากหน้า Users อย่าเก็บรหัสผ่านเริ่มต้นไว้ใน `.env.production`

เมื่อฐานข้อมูล production ทำงานอยู่แล้วและต้องการ deploy เฉพาะโค้ด ให้ build และอัปเดตเฉพาะ app service:

```sh
docker compose --env-file .env.production up -d --build --no-deps app
```

ข้อมูล PostgreSQL และไฟล์อัปโหลดอยู่ใน named volumes `dashboard_data` และ `dashboard_uploads` ตามลำดับ การ build หรือแทนที่ app container ไม่ลบ volumes เหล่านี้ ห้ามใช้ `docker compose down -v` บน production หากต้องการเก็บข้อมูล

ให้เก็บ `.env.production` ไว้นอก Git และตั้ง reverse proxy/TLS ตามโครงสร้างเซิร์ฟเวอร์ของคุณ ควรสำรองฐานข้อมูลก่อน deploy ที่มี migration ตัวอย่าง backup จาก PowerShell:

```powershell
docker compose --env-file .env.production exec -T db sh -lc 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > backup.dump
```

ระบบจะบังคับเข้าสู่ระบบก่อนดู Dashboard และตรวจสิทธิ์ซ้ำใน Server Actions และ Route Handlers ด้วย Session cookie มีอายุ 12 ชั่วโมง และใช้ `HttpOnly`, `SameSite=Lax` และ `Secure` เมื่อเปิดผ่าน HTTPS หากตั้ง `DASHBOARD_COOKIE_SECURE=false` จะอนุญาตคุกกี้ผ่าน HTTP ซึ่งควรใช้เฉพาะ staging ที่จำกัดอยู่บน loopback เท่านั้น

## เวอร์ชัน Blazor

โฟลเดอร์ `blazor` เป็นแอปเดียวกันที่เขียนด้วย ASP.NET Core และ Blazor ใช้ฐานข้อมูล ไฟล์อัปโหลด และบัญชีผู้ใช้ชุดเดียวกับเวอร์ชัน Next.js จึงเปิดคู่กันได้ รันในเครื่องด้วย .NET 10 ขึ้นไป หลังเปิดฐานข้อมูลพัฒนาแล้ว:

```sh
dotnet run --project blazor --launch-profile http
```

บน Docker Server service `blazor` จะไม่เริ่มเองเมื่อสั่ง `docker compose up` ตามปกติ สำรองฐานข้อมูลก่อนเปิดครั้งแรก เพราะแอปเขียนฐานข้อมูลทันทีที่เริ่ม (คัดลอกรายงานขึ้นวันใหม่) แล้วรัน:

```sh
docker compose --env-file .env.production up -d --build --no-deps blazor
```

- แอปเปิดที่พอร์ต `BLAZOR_PORT` (ค่าเริ่มต้น 3001) และใช้ค่าอื่นใน `.env.production` ร่วมกับเวอร์ชัน Next.js
- Reverse proxy ต้องรองรับ WebSocket เพราะทุกปุ่มทำงานผ่านการเชื่อมต่อนี้
- แอปนี้ไม่รัน migration เวอร์ชัน Next.js ยังเป็นตัวสร้างและแก้โครงสร้างฐานข้อมูล จึงต้องเปิดก่อนในการติดตั้งใหม่
- หยุดเวอร์ชันนี้โดยไม่กระทบเวอร์ชัน Next.js ด้วย `docker compose --env-file .env.production stop blazor`

## หน้าภาพรวมรายเดือนของ CSR & GA

เปิดจากปุ่ม Monthly overview ในหน้ารายวันของแผนก `CSR-GA` ข้อมูลกรอกและแก้ได้ในหน้านั้น หากต้องการนำเข้าข้อมูลจากรายงาน Excel ปี 2026 ให้รัน migration และสร้างแผนก `CSR-GA` ก่อน คัดลอกไฟล์ข้อมูล JSON ไปไว้ใน container แล้วรันสคริปต์ครั้งเดียว ไฟล์ข้อมูลมีรายละเอียดภายใน จึงไม่เก็บใน Git สคริปต์จะไม่นำเข้าหากหน้ารายเดือนมีข้อมูลอยู่แล้ว

```sh
docker compose --env-file .env.production cp csr-monthly-2026.json app:/tmp/csr-monthly.json
docker compose --env-file .env.production exec app node scripts/import-csr-monthly.mjs /tmp/csr-monthly.json
```

## โครงสร้างโปรเจกต์

```text
src/
  app/                       Routes, root layout, server actions
  components/
    dashboard/               การ์ดสรุป ตาราง และกิจกรรม
    ui/                      ปุ่ม การ์ด Badge และ Progress ที่ใช้ร่วมกัน
  db/                        Drizzle schema และ connection pool รวมผู้ใช้และแผนก
  lib/                       data access, validation และ design tokens
db/migrations/               SQL migrations ที่เพิ่มตามลำดับ
blazor/                      เวอร์ชัน Blazor พร้อม Dockerfile ของตัวเอง
scripts/                     migrations, ข้อมูลพัฒนา และ bootstrap ผู้ดูแล
Dockerfile                   Development และ production image
compose.dev.yaml              สภาพแวดล้อมพัฒนาพร้อม hot reload
compose.yaml                  สภาพแวดล้อม production สำหรับ server
```

## UI มาตรฐาน

ทุกหน้าของแอปใช้สี ฟอนต์ และระยะห่างตามค่ามาตรฐานใน `src/lib/theme-default.json` ซึ่งถูกผูกเป็น CSS variables ที่ root layout โดยตรง รูปแบบตัวอักษรใช้ class บทบาท เช่น `type-h1`, `type-h2`, `type-h3`, `type-body`, `type-caption` และ `type-metric` เพื่อให้หน้าตาสอดคล้องกันทั้งแอป ฟอนต์ Noto Sans Thai และ Sarabun รวมอยู่ใน bundle จึงไม่ต้องโหลดฟอนต์จากอินเทอร์เน็ต

## ฐานข้อมูลและการเพิ่ม migration

เพิ่มไฟล์ SQL ใหม่ใน `db/migrations/` โดยใช้เลขลำดับถัดไป เช่น `0002_add_team_members.sql` แล้วเริ่มแอปใหม่ ตัว migration runner จะบันทึกชื่อไฟล์ที่รันแล้วใน `app_migrations` จึงไม่รันซ้ำ

ในโหมดพัฒนา ใช้ `npm run db:setup` หลัง PostgreSQL พร้อม เพื่อรัน migration และเพิ่มข้อมูลตัวอย่าง เฉพาะโหมดพัฒนาเท่านั้นที่ seed ข้อมูลตัวอย่างอัตโนมัติ
