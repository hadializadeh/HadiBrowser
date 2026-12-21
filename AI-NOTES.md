# AI-NOTES (برای هوش مصنوعی؛ حافظهٔ AI کاربر خاموش است)

این فایل را اول هر گفتگوی جدید بخوان. README عمداً کوتاه می‌ماند؛ هر توضیح فنی اینجا بنویس، نه در README.

## قرارداد کار با کاربر (هادی)
- فارسی جواب بده. کاربر پروژه را به‌صورت zip (با پوشهٔ .git) می‌فرستد؛ zip کامل را برگردان.
- هر ویژگی/اصلاح = نسخهٔ جدید: `package.json` version؛ از v91.1 هر ویرایش **۰٫۱** زیاد می‌شود (91.1.0، 91.2.0 … 91.9.0) و هر ده ویرایش نسخهٔ اصلی جدید (91.9.0 → 92.0.0). قبلاً X.0.0 بود + `buildinfo.json` buildDate (تاریخ روز) + یک بند **۱ تا ۲ خطی** بالای `release-notes.md`. README را بزرگ نکن (فقط خط اول).
- نسخه باید حتماً عوض شود: workflow گیت‌هاب (`.github/workflows/release.yml`) فقط وقتی نسخهٔ package.json جدید باشد Release می‌سازد. Release با تگ `v<version>` در `hadializadeh/HadiBrowser`. مرجع «آخرین نسخه» همین GitHub است.
- بعد از تغییر: `node --check` فایل‌های عوض‌شده + تست‌ها: `node tools/test-sync.js`, `tools/test-server-sync.js`, `tools/test-sync-version.js`, `tools/test-sync-reset.js`, `tools/test-netcheck.js`؛ Hadi Drive: `cd hadidrive && node test/test.js && node test/test-delete.js`.
- خروجی فایل‌های متنی را با `cut`/`head -c` نخوان (UTF-8 فارسی می‌شکند)؛ با python بخوان.

## همگام‌سازی (sync.js، main.js بخش `syncCats`, settings/settings.js)
- فقط pCloud (پوشه) از v91.1 (سرور/فلش در UI و تنظیمات برداشته شد؛ serversync.js فقط برای تست‌ها مانده). هر «بخش» یک فایل `HadiBrowser-Sync/<id>.hsync` است: gzip(JSON) → AES-256-GCM با کلیدی از پسورد + Secret Key (scrypt). بدون پسورد هیچ چیز ارسال/دریافت نمی‌شود. `key.json` نمک و مقدار بررسی کلید است.
- سه‌طرفه: hash محلی/ابری در `<userData>/sync-state.json`؛ فقط محلی→ارسال، فقط ابر→دریافت، هر دو→ادغام (`merge`) یا جدیدتر می‌ماند. شمارندهٔ `c` داخل مهر؛ فایل با شمارندهٔ کمتر از دیده‌شده «قدیمی» است و نادیده گرفته و نسخهٔ این کامپیوتر دوباره نوشته می‌شود (v72، خطا نیست).
- هر بخش: `get/apply/merge/valid/count/view/keepCopy/startOnly`. `apply` همه‌جا یعنی «این را بگذار جای فعلی» (کوکی‌ها/رمزها/تاریخچه جایگزین می‌شوند). `view(data)` تعیین می‌کند چه چیزی در hash حساب شود.
- v73: هدر فایل `app:{v,b}` (نسخه+تاریخ ساخت، بیرون از مهر، فقط برای نمایش). هر خط تاریخچه `ver/build` (این کامپیوتر) و `rver/rbuild` (نویسندهٔ فایل) دارد؛ ستون «نسخه» در تنظیمات، قرمز اگر فرق کنند. پیام «برنامهٔ نسخهٔ ... نوشته» (`oldapp`) وقتی فایل enc 2 بعد از دیدن enc 3 بیاید.
- v73: «آخرین بار دیده شد» از فایل ضربان `dev-<id>.json` (رمزشده، هر اجرا حداکثر هر ۴ دقیقه) می‌آید، نه از بخش `computers` (آن فقط نام‌ها را همگام می‌کند و seen در hash نیست). `onDevices` در main.js فهرست را در `cfg.sync.computers` می‌گذارد.
- v74: `resetFromCloud(password, secretKey, checkLatest)`: ابتدا `checkLatestOnGitHub` (main.js؛ API `releases/latest` مخزن؛ اگر نسخهٔ برنامه کمتر باشد یا GitHub جواب ندهد ریست انجام نمی‌شود)، بعد پسورد+Secret Key، بعد همهٔ بخش‌هایی که در ابر هستند جایگزین می‌شوند (۳ نسخهٔ پشتیبان در `sync-backup`)، بخشی که در ابر نیست دست نمی‌خورد، حافظهٔ hash/شمارنده از صفر. UI: تنظیمات ← همگام‌سازی ← «ریست این کامپیوتر از ابر» (`sy:reset`).
- اپ نصب‌شدهٔ مستقل (portable) خودکار به‌روز نمی‌شود (`updater.js` فقط برای نسخهٔ نصب‌شده)؛ برای ریست باید دستی آخرین نسخه نصب شود.

- v91: لاگ فنی هر اجرا در `<userData>/logs/sync-debug.log` (`dlog` در sync.js؛ بدون داده/کلید) و خط «اجرا» (`action:'run'`، حداکثر ۶۰) برای هر اجرای خودکار/دستی در تاریخچه؛ UI پیش‌فرض آن‌ها را پنهان می‌کند. `report(extra)` گزارش متنی می‌سازد (`sy:report`، `sy:reportSave`)؛ لاگ هر کامپیوتر رمزشده در `log-<id>.json` (حداکثر هر ۱۰ دقیقه) نوشته و در گزارش کامپیوتر دیگر خوانده می‌شود. `writeRemote` بعد از نوشتن فایل را می‌خواند (قالب/hash باید همان باشد). `noteLegacy`: اگر فایل قدیمی (enc 2) ظرف ۳۰ دقیقه ۳ بار برگشت، نام و شناسهٔ نویسنده در خطا می‌آید (علت معمول: کامپیوتر با برنامهٔ قدیمی‌تر از ۷۳ مثل «Home» که بدون heartbeat است؛ باید آن برنامه به‌روز شود). `cleanupCloud` فایل‌های `SYNC_REMOVED`، نسخه‌های تکراری `.hsync`، `.tmp` قدیمی و dev/log کامپیوترهای ۹۰ روز ندیده را پاک می‌کند (پشتیبان در `sync-backup/cloud-removed`؛ نه در حالت سرور). تست: `tools/test-sync-v91.js`؛ تست‌هایی که فایل‌ها را می‌شمارند باید `dev-` و `log-` را نادیده بگیرند.

## گرفتاری‌های شناخته‌شده
- فایل‌های `dev-*.json` هم روی pCloud/سرور آپلود می‌شوند (NAME_RE در serversync.js اجازه می‌دهد). تست‌هایی که تعداد فایل را می‌شمارند باید `dev-` را نادیده بگیرند.
- مشکل «آخرین بازدید همیشه یک ساعت»: ریشه‌اش seen روزانه (تقسیم بر ۸۶۴۰۰۰۰۰) بود؛ دوباره آن را داخل hash بخش computers نگذار (هر اجرا ارسال می‌شود).

## بررسی شبکه (v75؛ netcheck.js، netpop/، بلوک «Network check» در main.js)
- تب تنظیمات «VPN» حالا «شبکه» است (`data-tab="vpn"` و `#vpn` همان ماند). آیکن 🌐 `#net` در نوار آدرس بین `#work` (کیف‌کار 💼) و `#vault`؛ `ui:netOpen` → پاپ‌آپ `netpop/` (WebContentsView، با blur بسته می‌شود). نقطهٔ رنگی روی آیکن از `netLevel` در state است.
- موتور `netcheck.js` خالص است (deps تزریقی) و با `tools/test-netcheck.js` تست می‌شود. مراحل: IP خروجی (ipwho.is ← ipinfo ← ipify) از سشن `netcheck-proxy`؛ IP واقعی از سشن `netcheck-direct` (کشورش از راه VPN پرسیده می‌شود)؛ پرچم VPN/دیتاسنتر از ipapi.is؛ IP سایت باز با DoH (از راه VPN) و DNS ویندوز (جواب 10.10.34.x = دروغ فیلترینگ)؛ لیک DNS با bash.ws و DNS ویندوز از `o-o.myaddr.l.google.com`؛ لیک WebRTC با یک WebContentsView پنهان (STUN)؛ زبان/منطقهٔ زمانی از همان صفحه.
- «گوگل از کجا می‌فهمد» = `googleFindings()`: خروجی ایران/همان IP مستقیم، دامنه‌های گوگل با مسیر مستقیم (`GOOGLE_PROBE_HOSTS` با `proxyLib.routeFor`)، لیک WebRTC/DNS، IP دیتاسنتر/VPN، منطقهٔ زمانی تهران، زبان فارسی.
- تنظیم: `cfg.netcheck = { requiredCountry:'US', needSites:[...] }` (پیش‌فرض‌ها در DEFAULTS). تاریخچه: `<userData>/logs/network-check.jsonl` (حداکثر ~۱۰۰ خط) + `logger`.
- WebRTC عمداً فقط **تشخیص** داده می‌شود؛ سیاست `setWebRTCIPHandlingPolicy` هنوز در هیچ تبی تنظیم نشده (ایدهٔ بعدی: گزینهٔ قفل WebRTC).
- سرویس‌های بیرونی (ipwho.is، ipapi.is، bash.ws، cloudflare-dns) در محیط توسعه تست زندهٔ واقعی نشده‌اند؛ فقط با دادهٔ ساختگی. اگر فرمت یکی عوض شود parserهای بالای netcheck.js را اصلاح کن.

## Hadi Drive: حذف (v76؛ hadidrive/src/engine.js)
- هر «پست» تلگرام = یک تکهٔ رمزشدهٔ فایل (یا ایندکس). `remove()` اول از ایندکس برمی‌دارد، بعد `deleteParts` را **await** می‌کند. قبل از v76 این فراخوانی فراموش‌شده بود (فقط لاگ) و با خطا/قطع اینترنت/بستن برنامه پست در کانال می‌ماند.
- حالا شناسهٔ پست‌ها اول در `vault.pendingDel` (خزانهٔ رمزشده) می‌رود، `flushDeletes()` (پشت سر هم، ۹۰تایی) پاکشان می‌کند، موفق‌ها از لیست درمی‌آیند. بعد از unlock هم دوباره امتحان می‌شود. جواب API: `{removed, pending, error}`؛ UI (`warnPending` در drive/app.js و `purge` در diary.js) اگر `pending>0` پیام می‌دهد.
- نسخهٔ HadiDrive.exe در CI از همین پوشه ساخته می‌شود (`release.yml`)، پس تغییر engine با انتشار نسخه می‌رسد.
- هنوز مشخص نیست: اگر کاربر منظورش کپی ذخیره‌شده روی دیسک («ذخیره روی کامپیوتر») بوده، آن فایل بیرون از درایو است و حذف درایو آن را پاک نمی‌کند.

## کوکی‌ها و فضاها (v89؛ spacekeys.js، tools/test-space-cookies.js)
- شناسهٔ هر فضا (`p`+hex) روی هر کامپیوتر تصادفی است؛ قبلاً کوکی‌ها زیر همان شناسه همگام می‌شدند و فضای هم‌نامِ ساخته‌شده روی کامپیوتر دیگر بی‌ورود می‌ماند (و بخش «فضاها» دو فضای هم‌نام می‌ساخت). حالا کلید کوکی `default` یا `n:<نام فضا>` است؛ `apply` همهٔ فضاهای محلی با آن نام را پر می‌کند. فایل‌های قدیمی (کلید = شناسه) خوانده می‌شوند.
- بخش `spaces`: `reidSpaces` فضای دارای شناسهٔ دیگر ولی همان نام را همان فضا می‌داند و قاعده‌های `profileSites` را به شناسهٔ محلی برمی‌گرداند. فضاهای هم‌نامِ تکراری که از قبل ساخته شده‌اند خودکار حذف نمی‌شوند (حذف فضا همگام نمی‌شود)؛ هر دو ورود را می‌گیرند.
- `cookieSyncSoon` در main.js: کوکی HttpOnly+Secure تازه → بعد از ۳ دقیقهٔ ثابت (نه debounce) فقط بخش cookies ارسال می‌شود. در `quit` بخش cookies اول همگام می‌شود (مهلت ۲۰ ثانیه است).

## پلیر: لایک/دیسلایک، تنظیمات، ترتیب (v90؛ apps/HadiPlayer/index.html، main.js بلوک «v90: HadiPlayer likes»)
- داده `{songs:{<id>:{r:1|-1|0,t,n,a}}, set:{every,order,t}}` در `<userData>/player-prefs.json`؛ `r:0` (برداشتن لایک) عمداً می‌ماند تا حذف هم همگام شود. ادغام: برای هر آهنگ جدیدترین `t`؛ برای `set` جدیدترین `set.t`. بخش همگام‌سازی `playerprefs`. بعد از `apply` همگام‌سازی، main به صفحه‌های پلیر پیام `prefs:changed` می‌فرستد (`hprefs.onChange` در tab-preload.js).
- IPC: `prefs:get/song/set` (فقط از hadiplayer://). در PWA/موبایل همان ساختار در localStorage (`hadipod:prefs`) است و همگام نمی‌شود. شناسهٔ آهنگ همان `id` فایل (`<نام پوشهٔ ریشه>/<مسیر>`) مثل آمار پخش است.
- دیسلایک: `load_track` / `play` / `toggle` / `goBack` / `go` / `restoreLast` همه رد می‌کنند. لایک: شمارندهٔ `sinceLike` (هر بار آهنگ موزیک خودکار بارگذاری شود +۱، لایک‌شده → ۰)؛ در `go(1)` اگر `sinceLike>=every-1` یکی از لایک‌های همان استخر (scope خواننده/جستجو) انتخاب می‌شود (`injected`). بعد از آن «بعدی» از جای قبلی لیست (`anchorId`) ادامه می‌دهد.
- ترتیب (شافل خاموش): `PR.set.order` = folder (پیش‌فرض قبلی) / new (تاریخ فایل، `mtc`) / title / search (رتبهٔ ارتباط با متن جستجو؛ بدون جستجو الفبایی) / artist. فقط موزیک؛ پادکست مثل قبل (دکمهٔ «جدید به قدیم» فقط در تب پادکست ماند). `sortMusic` هم برای لیست و هم برای `pool_` (پخش بعدی/قبلی) استفاده می‌شود. پیش‌فرض `every`=۱۰ (۰ = خاموش).


## v91.1 (فقط pCloud، کامپیوترها، جارو)
- همگام‌سازی فقط `provider:'pcloud'` است: `mergeCfg` هر مقدار دیگر را به pcloud برمی‌گرداند (همگام‌سازی خاموش + پیام «پوشه معتبر نیست»)؛ `sy:save` دیگر provider/server نمی‌پذیرد. کدهای server/usb (serversync.js، شاخه‌های `provider==='server'` در main/sync) فقط برای تست‌ها مانده و مرده‌اند.
- فهرست کامپیوترها: `cfg.computerNames = [{n,t,d}]` (d=حذف‌شده؛ تازه‌ترین `t` برنده). UI: فضاها ← «کامپیوترها» (`cn:list/add/remove`)، بخش sync `computers` فیلد `names` هم دارد (union)، و `deviceName` در `sy:save` فقط از همین فهرست پذیرفته می‌شود. بار اول از نام این کامپیوتر + کامپیوترهای شناخته‌شده پر می‌شود (t=1).
- جارو: `ui:sweepOpen` → پاپ‌آپ `sweep/` (مثل netpop؛ `sweep-preload.js`). `sweepInfo` فقط نام کوکی‌ها، تعداد/نام کلیدهای Storage و حجم (`navigator.storage.estimate`) را از تب فعال می‌خواند و هیچ مقدار و رمزی نشان نمی‌دهد. `sweep:clear`: کوکی‌های سایت (دامنهٔ دقیق یا `.domain` برای زیردامنه)، `ses.clearData({origins})` (در نبودش `clearStorageData`)، ردیف‌های تاریخچهٔ همان هاست در همان فضا (`history.forHost/removeHost`)، سپس بارگذاری دوبارهٔ تب. رمزهای ذخیره‌شده دست نمی‌خورد. پاک‌کردن تاریخچه همگام نمی‌شود (مثل `hs:delete`): کامپیوتر دیگر می‌تواند آن را برگرداند.
- رمزها: `pw:exportFile/pickImport/importPreview/importFile` از v59 برگردانده شد (فایل `.hbpw` بدون رمز؛ ورود از Bitwarden/Chrome CSV). مدیریت پروژه: دکمه‌های `work:export/import` در UI. حجم پوشهٔ داده: `s:dataSize`.
- Json Parser (`jsonparser/index.html`) کاملاً انگلیسی و LTR است؛ ترجمه نمی‌شود.

## v91.6: یک نسخهٔ یکسان برای همهٔ کامپیوترها (sdsync.js، main.js `syncCatsAll`)
- مفهوم «کامپیوتر» از UI و همگام‌سازی برداشته شد: بخش `computers`، فایل‌های `dev-<id>.json` (heartbeat در sync.js فقط `return` می‌کند؛ `cleanupCloud` فایل‌های `dev-*` را پاک می‌کند)، انتخاب نام و فهرست نام‌ها. `cfg.sync.deviceId` داخلی می‌ماند (شمارنده‌ها، آمار پخش، ستون تاریخچه)؛ `deviceName` = نام ویندوز و فقط در لاگ است. `cfg.computerNames`/`cleanComputerNames` در main.js مرده‌اند (می‌شود بعداً پاک کرد).
- اسپید دیال: بخش `speeddial` حالا `{apps:[...]}` است (یک فهرست). فایل قدیمی `{byDevice}` با `sdsync.appsOf` خوانده می‌شود (اجتماع همهٔ کامپیوترها). ادغام وقتی هر دو طرف عوض شده‌اند: ترتیب این کامپیوتر + موارد فقط-طرف-دیگر؛ پس **حذف فقط وقتی همگام می‌شود که یک طرف عوض شده باشد** (receive)؛ حذف هم‌زمان با ویرایش طرف دیگر برمی‌گردد. (tombstone هنوز نیست؛ ایدهٔ بعدی: snapshot پایهٔ رمزشده برای سه‌طرفه واقعی.)
- `SYNC_REMOVED = ['session','computers']`؛ `general/apps/vpn/servers` دوباره همگام می‌شوند (از v79 برداشته شده بودند). `apply` سرورها `root/command/autostart` محلی را نگه می‌دارد، `general` مسیر دانلود محلی را.
- نسخهٔ قدیمی‌تر روی کامپیوتر دیگر فایل جدید `speeddial` را «نامعتبر» می‌داند تا به‌روز شود. تست: `tools/test-sdsync.js`.

## v91.7: ادغام سه‌طرفه با حذف (merge3.js، sync.js `saveBase/loadBase`)
- بعد از هر `settle` نسخهٔ توافق‌شدهٔ هر بخش (base) رمزشده در `<userData>/sync-base/<id>.json` ذخیره می‌شود (`st.baseH` = hash آخرین base). بخش‌ها می‌توانند `merge3(base, local, remote)` داشته باشند (در حالت هر دو طرف عوض‌شده و حالت legacy)؛ بدون آن `merge(local, remote)` مثل قبل. بدون base (اولین ادغام بعد از ارتقا) اجتماع گرفته می‌شود، حذف حدسی نیست.
- قاعده‌ها (`list3/map3`): حذف در یک طرف + بی‌تغییر در طرف دیگر = حذف؛ حذف در یکی + ویرایش در دیگری = ویرایش می‌ماند؛ هر دو ویرایش = `pick` (پیش‌فرض این کامپیوتر). شیر ایمنی: اگر حذف‌ها ≥۲۰ و >۶۰٪ base باشد حذف‌ها نادیده می‌شود (بخش نیمه‌خالی خوانده‌شده نباید بقیه را پاک کند).
- `merge3` دارند: general (map3 فیلد به فیلد)، speeddial، apps، passwords، work، bookmarks، permissions، blocker، vpn، servers، cookies، history. `spaces`، `sdpics`، `plays`، `playerprefs` همان `merge` اجتماعی‌اند (حذف فضا از v91.9 با tombstone همگام می‌شود (بخش «v91.9 فضاها» پایین)). تست‌ها: `tools/test-merge3.js`, `tools/test-sync-delete.js`.

## v91.8: بدون «دستگاه» در همگام‌سازی؛ حذف خروجی/ورودی کوکی و دکمهٔ پاک‌سازی ابر
- ملاک همگام‌سازی فقط فضا (Space) و زمان است. هدر فایل `.hsync` دیگر `device:{id,name}` ندارد؛ خطوط تاریخچه `device/devId` ندارند و ستون «کامپیوتر» در جدول تاریخچه برداشته شد. خواندن فایل‌های قدیمی که `device` دارند بی‌مشکل است (نادیده گرفته می‌شود). `cfg.sync.deviceId` فقط داخلی می‌ماند (شمارنده‌ها، آمار پخش، `log-<id>.json`). پیام `noteLegacy` دیگر نام کامپیوتر نویسنده را نمی‌گوید.
- `cookieport.js`، تست‌اش، IPCهای `ck:*` و بخش «خروجی/ورودی دستی کوکی‌ها» حذف شد (سینک خودکار بخش `cookies` و کلید فضا مثل v89 می‌ماند).
- دکمهٔ «پاک‌سازی پوشهٔ ابر» و IPC `sy:cleanup` حذف شد؛ `cleanupCloud` روزی یک بار خودکار می‌ماند و `syncLib.cleanupNow` فقط برای تست است.

## v91.9: فضاها با کلید ثابت (spacekeys.js، main.js بخش `spaces` و `passwords` در syncCats)
- هر پروفایل/فضا فیلد `sk` دارد: فضاهای قدیمی `n:<نام زمان ارتقا>` (قطعی؛ دو کامپیوتر جدا همان را می‌سازند)، فضاهای تازه `k:<hex>` تصادفی (`spaceKeys.newSk`). `name` فقط عنوان است و آزادانه عوض می‌شود. `skOf(p)` اگر `sk` نبود از نام می‌سازد. در بارگذاری cfg همه `sk` می‌گیرند (فریز می‌شود).
- کلید کوکی‌ها `default` یا همان `sk` است (`canonKey/targets` با `isKey`: `n:` یا `k:`). رمزها `spaceSk` را هم می‌برند (`spaceName` فقط برای فایل‌های قدیمی). `reidSpaces` با `sk` فضای هم‌کلید را همان فضا می‌داند.
- حذف: `cfg.deletedSpaces=[{sk,t}]` (تا ۵۰۰، برای همیشه؛ `mergeDeleted`). `deleteProfileData` کلید را ثبت می‌کند؛ بخش `spaces` آن را می‌فرستد و در `apply` هر فضای محلیِ دارای آن کلید را (بعد از `closeSpaceTabs`) پاک می‌کند؛ `merge` هم فضاهای حذف‌شده را از اجتماع بیرون می‌اندازد. `keepCopy:true` برای بخش `spaces`. چون کلید فضای تازه همیشه نو است، ساختن دوبارهٔ فضا با همان عنوان مشکلی ندارد.
- پاک‌کردن تاریخچه از v91.10 همگام می‌شود (پایین).

## v91.10: حذف تاریخچه همگام می‌شود (history.js «purge»، main.js `notePurge`/`histRowsLocal`، بخش `history` در syncCats)
- هر حذف (`hs:clear` همه/امروز/هفته، `hs:delete` یک ردیف، `sweep:clear` یک سایت در یک فضا) یک «purge» ثبت می‌کند: `{t, from?, host?, url?, ps?, pid?}` در `cfg.historyPurges` (تا ۳۰۰ و ۱۸۰ روز؛ `mergePurges`). معنی: هر ردیفِ منطبق که `time<=t` باشد حذف است؛ بازدید بعد از `t` می‌ماند. بخش `history` حالا `{items, purges}` است؛ در `apply/merge/merge3` بعد از ادغام `applyPurges` اجرا می‌شود، پس از شیر ایمنی merge3 (حذف انبوه) رد می‌شود.
- ردیف‌ها با `ps` (کلید ثابت فضا؛ `''` = عمومی) همگام می‌شوند چون شناسهٔ فضا روی هر کامپیوتر فرق دارد؛ `histRowsLocal` در دریافت `profile` را به شناسهٔ محلی برمی‌گرداند و کلید ادغام `ps|time|url` است. ردیف فایل‌های قدیمی (بدون `ps`) با `pid` مقایسه می‌شود. تست: `tools/test-history-purge.js`. حذف فضا فقط ردیف‌های آن را پاک نمی‌کند (هنوز).

## v92.0: فهرست‌های VPN در صفحهٔ تنظیمات بعد از سینک تازه می‌شوند
- بخش sync `vpn` از قبل هر دو فهرست (`proxySites`, `directSites`) را همگام می‌کرد، ولی صفحهٔ تنظیمات فقط در بارگذاری اولیه `fill()` می‌شد؛ پس بعد از دریافت از ابر فهرست قدیمی دیده می‌شد و «ذخیره» آن را روی تغییر همگام‌شده می‌نوشت. حالا `syncAfterCfg` پیام `cfg:synced` به صفحهٔ تنظیمات می‌فرستد (`bapi.onCfgSynced` در tab-preload.js) و `refreshVpnLists()` (settings.js) فهرست‌ها را تازه می‌کند، مگر کاربر چیزی ذخیره‌نشده تایپ کرده باشد (`vpnDirty`). همین تازه‌سازی موقع باز کردن تب VPN هم انجام می‌شود.
- حذف یک سایت وقتی همگام می‌شود که base (ادغام سه‌طرفه) وجود داشته باشد؛ اولین ادغام بعد از ارتقا اجتماع می‌گیرد و حذف حدسی نیست.

## v92.1: تاریخچه بدون کامپیوتر
- فیلد `dev` از ردیف‌های تاریخچه (history.js، ادغام و `devBrief` در main.js، برچسب در history/history.js) برداشته شد؛ فایل‌های قدیمی که `dev` دارند بی‌مشکل خوانده می‌شوند و فیلد نادیده گرفته می‌شود. `history.init(dir, dev)` هنوز آرگومان دوم را می‌گیرد ولی استفاده نمی‌کند. `deviceId` فقط داخلی می‌ماند (شمارنده، آمار پخش که برای هر کامپیوتر جدا شمرده می‌شود تا دوبار جمع نشود، لاگ).

## v92.2: آمار پخش = رویداد (main.js `normPlays/mergePlays/addPlay/playsView`، tools/test-plays.js)
- قالب داخلی و ابری `{v:2, s:{<id>:{n,a,e:{'YYYY-MM'|'old':[<شناسهٔ رویداد>]}}}}`. هر پخش تازه یک شناسهٔ یکتا (زمان+تصادفی) است؛ ادغام = اجتماع؛ تعداد = طول آرایه. فایل قدیمی `{songs:{id:{m:{ym:{<کامپیوتر>:n}}}}}` خوانده و به رویداد `<کامپیوتر>.<i>` تبدیل می‌شود (قطعی، روی همهٔ کامپیوترها یکسان). `old` (قبل از v81) هم همین‌طور با `addOld` و شناسهٔ ثابت.
- فایل جدید کلید `songs` ندارد تا برنامهٔ قدیمی‌تر (`valid` قدیمی) آن را نامعتبر بداند و دست نزند. `plays:get` به صفحهٔ پلیر همان شکل قبلی را می‌دهد (`m[ym]={all:count}`)، پس index.html عوض نشد؛ PWA/موبایل همان localStorage خودش را دارد.
- `deviceId` فقط برای شناسهٔ رویدادهای `old` و تبدیل فایل قدیمی استفاده می‌شود.

## v92.3: هیچ‌چیز وابسته به کامپیوتر نیست (شروع از صفر)
- `cfg.sync.deviceId/deviceName/computers`، `cfg.computerNames`، `cfg.sdDevices`، `onDevices`/`devicesHook`، `heartbeat`، `writeRunLog`/`readOtherLogs` (فایل‌های `dev-*.json` و `log-*.json`) و `history.init(dir, dev)` برداشته شد؛ `loadCfg` مقدارهای قدیمی را پاک می‌کند. `cleanupCloud` هر `dev-*`/`log-*` را به‌عنوان بازمانده پاک می‌کند. گزارش sync دیگر لاگ کامپیوترهای دیگر را نمی‌خواند (فقط لاگ همین اجرا).
- اسپید دیال: تنظیمات هنوز با «شناسهٔ فهرست» حرف می‌زند؛ ثابت `SD_ONE='main'` (`sd:get/sd:save`) فقط همین یک فهرست را دارد. آمار پخش `old` شناسهٔ ثابت `o.<i>` دارد (روی همهٔ کامپیوترها یکی؛ بزرگ‌تر برنده).
- تست‌های sync هنوز `deviceId/deviceName` را در `getCfg` می‌دهند؛ sync.js آن‌ها را نمی‌خواند.

## v92.4: اسپید دیال بدون «فهرست کامپیوتر»؛ تاریخچهٔ sync ساده
- `sd:get` → `{syncOn, apps}`، `sd:save(apps)` (بدون شناسه)؛ `SD_ONE/sdAll` برداشته شد. `settings/speeddial.js` فقط `data.apps` را می‌خواند.
- تاریخچهٔ همگام‌سازی در تنظیمات: ردیف‌های `run` همیشه پنهان‌اند (تیک `syShowRuns` و ستون نسخه/`syVerCell` برداشته شد). زمان آخرین موفقیت در `#syStatus` از `view.lastOk` می‌آید. CSS `.syver` بی‌استفاده مانده.

## v92.5: Hadi Drive جدا از رمز sync؛ بدون Secret Key؛ قفل تاپیک = فایل + رمز
- **رمز درایو جدا:** `main.js` فایل `drive-cred.bin` (safeStorage؛ `driveCredLoad/Save/Clear`) دارد. `drivemgr` با `credentials: () => driveCredLoad() || masterLoad()` باز می‌کند و با `onUnlocked` (اولین بازشدن موفق با رمز master) همان را در `drive-cred.bin` کپی می‌کند، پس درایوهای قدیمی خودکار از sync جدا می‌شوند. IPC تازه: `hdrive:saveCred(pw, sk)`، `hdrive:forgetCred` (preload: `host.saveCred/forgetCred`). `sy:protSet/Join/Forget` دیگر به درایو کاری ندارند. `host.master` و `toMaster` (یکی‌کردن درایو با رمز اصلی) از `drive/app.js` برداشته شد.
- **درایو بدون Secret Key:** `openOrCreate`: `sk = given || (useSecretKey === true ? newSecretKey() : null)` (پیش‌فرض: بدون کلید؛ salt با flag 0). درایو قدیمی همچنان با Secret Key (flag 1) باز می‌شود. `changePassword(old, new, code, newSecretKey, dropSecretKey)` + `POST /api/password {dropSecretKey:true}`: با پسورد قبلی دوباره‌کلید می‌شود بدون Secret Key، `secret.key` پاک می‌شود؛ کامپیوتر دیگر با رمز قدیمی `password-changed` می‌گیرد و پسورد را یک بار دوباره می‌زند (همان مسیر قبلی).
- **قفل تاپیک:** `lockPrepare(folder, pw, {legacy})` پیش‌فرض بدون Secret Key و بدون کد بازیابی (`makeKeyfile` با `sk ? 1 : 0`؛ `locks[id]` با `v:2` و بدون `rec`)؛ `lockCommit(pid)` چیزی را دوباره تایپ نمی‌خواهد. `lockOpen`: Secret Key فقط وقتی لازم است که salt فایل کلید flag 1 دارد (قفل قدیمی)؛ `remember:true` رمز قفل را در `vault.lockPw[folder]` (داخل خزانهٔ رمزشده) نگه می‌دارد، بعد از آن `lockOpen(top,{path})` فقط با فلش باز می‌شود؛ رمز یادداشت‌شده‌ای که دیگر جور نیست خودش پاک می‌شود (`forgetLockMemory`). `lockPub` فیلد `pw` دارد. `legacy:true` فقط برای تست‌های قفل قدیمی است و در UI نیست.
- UI: `drive/diary.js` (`lockScreen`، `lockWizard` دو مرحله‌ای)، `drive/app.js` (مرحلهٔ کانال و پسورد، صفحهٔ قفل، تنظیمات: «حذف Secret Key»، «فراموش کردن پسورد روی این کامپیوتر»). تست: `cd hadidrive && node test/test.js` (۴۸ گروه؛ دو گروه تازهٔ v92.5). **موتور تغییر کرده؛ `HadiDrive.exe` باید با همین نسخه ساخته شود.**
- **ریسک آگاهانه:** بدون Secret Key امنیت درایو فقط به قوی بودن پسورد (≥۱۲ حرف، scrypt 2^17) بستگی دارد؛ قفل جدید بدون کد بازیابی است (گم شدن همهٔ نسخه‌های فایل کلید یا رمز = از دست رفتن محتوای آن تاپیک).

## v92.6: پلیر: تگ‌ها، نحوهٔ پخش، بدون سقف تاریخچه
- **تگ‌ها** داخل `player-prefs.json` (بخش sync `playerprefs`): `tags: {id:{n,t,x}}` (x=1 حذف‌شده، برای رسیدن حذف به کامپیوترهای دیگر) و `songs[id].g` (آرایهٔ idها) + `gt` (زمان آخرین تغییر تگ). `mergePrefs` لایک (`r,t`) و تگ (`g,gt`) هر آهنگ را جدا و «تازه‌تر برنده» ادغام می‌کند. IPC: `prefs:tag {op:add|ren|del,id,name}`، `prefs:songTags {id,tags,name,artist}` (preload: `hprefs.tag/songTags`). برنامهٔ قدیمی‌تر از ۹۲٫۶ فیلدهای تازه را نمی‌شناسد و موقع ذخیره دور می‌ریزد، پس همهٔ کامپیوترها را بروز کن.
- **UI پلیر** (`apps/HadiPlayer/index.html`): `S.mode` = `sort|shuffle|least|tag` (+`S.tags`, `S.tagRand`)؛ `S.shuf/S.least` از روی mode ساخته می‌شوند (`syncMode`). دکمهٔ `#pm` جای شافل، شیت `#pms`؛ آیکن تگ `#tgb` + شیت `#tgs`؛ آیکن متن آهنگ `#lyb` در `.fh`. `render()` لیست موزیک را بر اساس mode می‌چیند/فیلتر می‌کند، `pool_` و `go()` هم همین‌طور. حذف شد: `#lpb`، `#qb`، `#qs`. ساخت/تغییر نام/حذف تگ فقط در تنظیمات.
- **تاریخچه:** `history.add/replaceAll` سقف ندارند (`cfg.history.max` نادیده است).


## v92.7: Secret Key و کد بازیابی کلاً حذف؛ درایو با رمز sync
- `strongkey.derive(pw, salt)`، `sync.setPassword(pw)`، `joinPassword(pw)`، `resetFromCloud(pw, checkLatest)` بدون Secret Key. `hadidrive/src/crypto.js`: `deriveMaster(pw, salt)` فقط scrypt؛ `newSecretKey/recovery*` برداشته شد (بایت flags در salt همیشه ۰ است). کاربر از صفر شروع کرد، پس سازگاری با داده/قفل قدیمی نیست.
- رمز درایو = رمز sync: `master-cred.bin` فقط `{pw}`؛ `drive-cred.bin` و IPCهای `hdrive:saveCred/forgetCred` و `sy:masterShow` برداشته شد. `drivemgr` با `credentials: masterLoad` باز می‌کند. صفحهٔ درایو: ساخت درایو با `host.master()`؛ اگر رمز sync نیست پیام «اول در تنظیمات رمز را بزن»؛ اگر درایو با رمز دیگری بود، «یکی کردن رمز» (`toMaster`). دکمهٔ «عوض کردن پسورد» از تنظیمات درایو برداشته شد (رمز همان رمز sync است).
- قفل تاپیک: `lockPrepare(folder, pw)`، `lockCommit(pid)`، `lockOpen(folder,{path,password,remember})`؛ `locks[id] = {id, v:2, kid, created}`؛ `remember` فقط رمز را در `vault.lockPw` نگه می‌دارد.
- تست‌ها اجرا شدند: `hadidrive/test/test.js` (۴۷ گروه) و `test-delete.js`، `tools/test-sync*.js`.


## v92.8: زبان پیش‌فرض انگلیسی
- `cfg.language` و `uiLang` پیش‌فرض `'en'`؛ هر مقدار غیر `'fa'` انگلیسی حساب می‌شود. ترجمه همچنان لایهٔ «کلید فارسی ← انگلیسی» در `i18n/en.js` است (متن فارسی در کد می‌ماند).
- کلیدهایی که با `~` شروع می‌شوند «تکه‌متن»‌اند (مثل `'خطا: '` که کد به متن پویا می‌چسباند)؛ `i18n/core.js` فقط وقتی هیچ تطبیق کامل یا الگوی `{0}` پیدا نشد، تکه‌ها را داخل متن جایگزین می‌کند. متن جدید فارسی در کد = یک کلید جدید در en.js (یا تکه با `~`).
- پیام‌های ترجمه‌شده توسط عامل‌ها زمینه‌شان را در کد ندیده‌اند؛ اگر جایی عجیب خواند، همان کلید را در en.js درست کن.

## v92.9: Note (ZargarDoc)
- `hadinote://app/` در فضای عمومی، `note/` (سرور و UI اصلی)، `notemgr.js` (چرخهٔ موتور، مسیرها، ZIP و IPC محدود)، `window.hnote` در tab-preload.js. موتور در main و فقط loopback با توکن یک‌بارمصرف داخلی؛ رمزنگاری/رمز کاربری ندارد. هیچ دادهٔ Note به sync افزوده نشده است. آیکن و شناسهٔ app = Note/note.
- مسیر پیش‌فرض: `<userData>/Note/{data,File,backups}` و تنظیمات محلی `settings.json`. سه مسیر مستقل مثل ZargarDoc، کاربر می‌تواند بانک و فایل‌های قدیمی را انتخاب کند؛ ابتدا ZargarDoc قدیمی بسته باشد. ورود/خروج ZIP قدیمی سازگار است، برای تعویض بانک نسخهٔ قبلی نگه داشته می‌شود. در صورت شکست دسترسی مسیر، صفحهٔ بازیابی نمایش داده می‌شود.
- نسخهٔ داخلی تابع HadiBrowser است؛ بروزرسانی از همان About. `Ctrl+S` در Note ذخیرهٔ یادداشت است. `node tools/test-note.js` تست یکپارچهٔ موتور + پروتکل + مسیرها و ZIP (اگر وابستگی‌های npm نصب باشند).
