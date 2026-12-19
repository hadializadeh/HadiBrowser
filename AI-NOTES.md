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
- `merge3` دارند: general (map3 فیلد به فیلد)، speeddial، apps، passwords، work، bookmarks، permissions، blocker، vpn، servers، cookies، history. `spaces`، `sdpics`، `plays`، `playerprefs` همان `merge` اجتماعی‌اند (حذف فضا عمداً همگام نمی‌شود: apply هیچ فضایی را پاک نمی‌کند). تست‌ها: `tools/test-merge3.js`, `tools/test-sync-delete.js`.

## v91.8: بدون «دستگاه» در همگام‌سازی؛ حذف خروجی/ورودی کوکی و دکمهٔ پاک‌سازی ابر
- ملاک همگام‌سازی فقط فضا (Space) و زمان است. هدر فایل `.hsync` دیگر `device:{id,name}` ندارد؛ خطوط تاریخچه `device/devId` ندارند و ستون «کامپیوتر» در جدول تاریخچه برداشته شد. خواندن فایل‌های قدیمی که `device` دارند بی‌مشکل است (نادیده گرفته می‌شود). `cfg.sync.deviceId` فقط داخلی می‌ماند (شمارنده‌ها، آمار پخش، `log-<id>.json`). پیام `noteLegacy` دیگر نام کامپیوتر نویسنده را نمی‌گوید.
- `cookieport.js`، تست‌اش، IPCهای `ck:*` و بخش «خروجی/ورودی دستی کوکی‌ها» حذف شد (سینک خودکار بخش `cookies` و کلید فضا مثل v89 می‌ماند).
- دکمهٔ «پاک‌سازی پوشهٔ ابر» و IPC `sy:cleanup` حذف شد؛ `cleanupCloud` روزی یک بار خودکار می‌ماند و `syncLib.cleanupNow` فقط برای تست است.
