'use strict';
// Shared translations for the main process (require) and the renderer (<script>).
(function (root) {
  const ru = {
    // navigation
    'nav.home': 'Главная', 'nav.servers': 'Серверы', 'nav.routing': 'Маршруты', 'nav.settings': 'Настройки', 'nav.logs': 'Журнал',
    'win.minimize': 'Свернуть', 'win.close': 'Закрыть',

    // status
    'status.on': 'Подключено', 'status.connecting': 'Подключение…', 'status.error': 'Ошибка подключения', 'status.off': 'Отключено',
    'status.tapToConnect': 'Нажмите, чтобы подключиться',

    // home
    'home.addFirst': 'Сначала добавьте сервер', 'home.addServer': 'Добавить сервер',
    'home.speed': 'Скорость', 'home.download': 'Загрузка', 'home.upload': 'Отдача',
    'home.mode': 'Режим', 'mode.proxy': 'Системный прокси', 'mode.tun': 'Весь трафик',
    'mode.proxyHint': 'Через VPN идут браузеры и программы, которые используют системный прокси.',
    'mode.tunHint': 'Через VPN идёт трафик всех программ и игр.', 'mode.tunNeedsAdmin': 'Нужны права администратора.',
    'home.routing': 'Маршрутизация',
    'preset.global': 'Всё через VPN', 'preset.direct': 'Только список',
    'preset.globalHint': 'Весь трафик идёт через сервер, кроме исключений.',
    'preset.globalRuHint': 'Весь трафик через сервер, российские сайты — напрямую.',
    'preset.directHint': 'Через VPN идут только сайты и программы из вашего списка, остальное — напрямую.',
    'home.realDelay': 'Проверить реальную задержку', 'home.checking': 'Проверяю…',
    'home.speed': 'Скорость загрузки', 'home.speedHint': 'Через VPN, до 8 МиБ', 'home.speedResult': 'Загрузка через VPN: {speed} Мбит/с',
    'servers.icmpNone': 'Нет ответа ICMP', 'err.speedFailed': 'Не удалось измерить скорость загрузки через VPN.',
    'home.delayOk': 'Задержка через VPN: {ms} мс', 'home.delayFail': 'Сервер не отвечает',
    'home.autoAll': 'Авто — все серверы', 'home.autoGroup': 'Авто — {name}', 'home.autoMeta': 'Самый быстрый из {n} серверов',

    // servers
    'servers.title': 'Серверы', 'servers.sub': 'Выберите сервер — подключение переключится на него сразу.',
    'servers.emptySub': 'Здесь будут ваши серверы, группы балансировки и подписки.', 'servers.emptyTitle': 'Серверов пока нет',
    'servers.emptyText': 'Скопируйте ссылку vless:// или ссылку на подписку и нажмите «Вставить из буфера».',
    'servers.fromClipboardShort': 'Вставить из буфера', 'servers.enterLinkShort': 'Ввести ссылку', 'servers.qrShort': 'QR с экрана',
    'servers.subShort': 'Подписка', 'servers.search': 'Поиск по названию или адресу', 'servers.pingAll': 'Пинг всех',
    'servers.updateSubs': 'Обновить подписки', 'servers.add': 'Добавить', 'servers.ping': 'Пинг', 'servers.auto': 'Авто',
    'servers.autoTitle': 'Автоматически выбирать самый быстрый сервер', 'servers.update': 'Обновить',
    'servers.nothingFound': 'Ничего не найдено', 'servers.subEmpty': 'В подписке нет серверов',
    'servers.manual': 'Мои серверы', 'servers.subscription': 'Подписка', 'servers.pingFail': 'нет', 'ms': 'мс',
    'servers.balancer': 'Балансировка · {n} серверов',
    'servers.countries': 'Страны выхода', 'servers.allCountries': 'Все страны', 'servers.countryCount': 'Серверов и групп: {n}',
    'home.currentServer': 'Сейчас используется', 'home.resolvingServer': 'Определяем выбранный сервер…', 'home.autoOnConnect': 'Конкретный сервер будет выбран при подключении',
    'home.lastConnection': 'Сервер последнего соединения', 'home.balancerHint': 'Балансировщик может выбирать разные серверы для разных соединений.',
    'add.file': 'Импорт из файла…', 'add.fileTypes': 'Подписки и конфигурации',
    'settings.xrayMissing': 'Xray не установлен',
    'sub.never': 'ещё не обновлялась', 'sub.justNow': 'обновлена только что', 'sub.minAgo': 'обновлена {n} мин назад',
    'sub.hAgo': 'обновлена {n} ч назад', 'sub.dAgo': 'обновлена {n} дн назад', 'sub.error': 'Ошибка: {e}',
    'sub.until': 'до {date}', 'sub.used': 'Использовано {used} из {total}',
    'unsupported.transport': 'Транспорт «{t}» не поддерживается ядром sing-box',
    'unsupported.reality-nopbk': 'В ссылке Reality нет публичного ключа (pbk)',

    // add menu
    'add.clipboard': 'Вставить из буфера обмена', 'add.manual': 'Ввести ссылку вручную…', 'add.qrScreen': 'Сканировать QR-код на экране',
    'add.qrFile': 'QR-код из файла…', 'add.sub': 'Добавить подписку…',
    'add.title': 'Добавить сервер', 'add.text': 'Вставьте ключ AmneziaWG (vpn://), профиль .conf, ссылку vless://, подписку или JSON Xray.',
    'err.awgProfile': 'Не удалось прочитать профиль AmneziaWG с одним узлом.',
    'err.awgStart': 'Не удалось запустить AmneziaWG. Проверьте параметры профиля.',
    'err.noAwg': 'Ядро AmneziaWG отсутствует. Выполните npm.cmd run fetch-awg.',
    'add.added': 'Добавлено серверов: {n}', 'add.dupes': 'Эти серверы уже есть в списке', 'add.none': 'Не найдено поддерживаемых серверов',
    'add.skipped': 'Пропущено ссылок с ошибками: {n}',
    'subdlg.title': 'Новая подписка', 'subdlg.text': 'Ссылку на подписку выдаёт ваш VPN-провайдер. Серверы из неё будут обновляться автоматически.',
    'subdlg.url': 'Ссылка', 'subdlg.name': 'Название (необязательно)', 'subdlg.namePh': 'Например, «Работа»',
    'subdlg.loading': 'Загружаю подписку…', 'subdlg.added': 'Подписка добавлена: {n} серверов', 'subdlg.failed': 'Не удалось загрузить подписку',
    'sub.updated': 'Подписка обновлена: {n} серверов', 'sub.allUpdated': 'Подписки обновлены', 'sub.someFailed': 'Не все подписки удалось обновить',

    // menus
    'menu.rename': 'Переименовать', 'menu.copyLink': 'Скопировать ссылку', 'menu.delete': 'Удалить',
    'menu.note': 'Личная пометка', 'note.example': 'Например, Германия', 'note.saveFailed': 'Не удалось сохранить пометку',
    'menu.editSub': 'Изменить подписку', 'menu.copySub': 'Скопировать ссылку подписки', 'menu.deleteSub': 'Удалить подписку',
    'rename.title': 'Переименовать сервер', 'copied': 'Ссылка скопирована',
    'subedit.title': 'Подписка', 'subedit.name': 'Название', 'subedit.url': 'Ссылка',
    'subdel.title': 'Удалить подписку?', 'subdel.text': '«{name}» и все её серверы будут удалены.',
    'clearConfigs.button': 'Очистить всё', 'clearConfigs.title': 'Удалить все конфигурации?',
    'clearConfigs.text': 'Будут удалены все серверы и группы балансировки ({servers}), а также подписки ({subs}), включая скрытые фильтром. VPN будет отключён. Настройки приложения и маршрутизации сохранятся. Отменить удаление нельзя.',
    'clearConfigs.confirm': 'Удалить всё', 'clearConfigs.clearing': 'Удаляем…', 'clearConfigs.done': 'Все конфигурации удалены', 'clearConfigs.failed': 'Не удалось удалить конфигурации',

    // dialogs
    'dlg.ok': 'Готово', 'dlg.cancel': 'Отмена', 'dlg.add': 'Добавить', 'dlg.save': 'Сохранить', 'dlg.delete': 'Удалить',
    'admin.title': 'Нужны права администратора',
    'admin.text': 'Режим «Весь трафик» создаёт виртуальный сетевой адаптер. Для этого Windows требует права администратора. Перезапустить приложение с ними и сразу подключиться?',
    'admin.restart': 'Перезапустить',

    // routing
    'routing.title': 'Маршруты', 'routing.sub': 'Решите, что идёт через VPN, а что — напрямую. Изменения применяются сразу.',
    'routing.globalTitle': 'Всё через VPN', 'routing.globalText': 'Весь интернет-трафик идёт через сервер, кроме исключений — их можно указать ниже.',
    'routing.directTitle': 'Только список через VPN', 'routing.directText': 'Через VPN идут только сайты и программы из списка. Всё остальное — напрямую.',
    'routing.ruDirect': 'Российские сайты напрямую', 'routing.ruDirectHint': 'Зоны .ru/.рф, российские сервисы и IP-адреса — без VPN. Банки и Госуслуги работают как обычно.',
    'routing.ads': 'Блокировать рекламу', 'routing.adsHint': 'Отсекает известные рекламные и трекинговые домены',
    'routing.vpnList': 'Сайты через VPN',
    'routing.vpnListHint': 'Только эти сайты и сервисы идут через VPN. Домены или IP, по одному на строке; поддомены включаются автоматически.',
    'routing.directList': 'Сайты напрямую',
    'routing.directListHint': 'Исключения: эти сайты и сервисы открываются без VPN. Домены или IP, по одному на строке.',
    'routing.directProc': 'Программы напрямую', 'routing.directProcHint': 'Имена .exe-файлов. Удобно для игр и торрентов. Работает в режиме «Весь трафик» и для программ, которые используют системный прокси.',
    'routing.proxyProc': 'Программы через VPN', 'routing.proxyProcHint': 'Имена .exe-файлов, регистр не важен. Надёжно работает в режиме «Весь трафик»: в режиме «Системный прокси» программа должна сама использовать системный прокси.',
    'routing.lanNote': 'Локальная сеть (192.168.x.x, 10.x.x.x и другие частные адреса) всегда работает напрямую: роутер, принтеры и сетевые диски доступны без VPN.',
    'routing.saved': 'Правила сохранены',

    // settings
    'settings.title': 'Настройки', 'settings.appVersion': 'karlik client {v}', 'settings.core': 'sing-box {v}', 'settings.coreMissing': 'ядро не найдено',
    'settings.admin': 'запущено с правами администратора',
    'settings.general': 'Общие', 'settings.language': 'Язык', 'settings.languageHint': 'Язык интерфейса',
    'lang.auto': 'Как в системе', 'lang.ru': 'Русский', 'lang.en': 'English',
    'settings.autoConnect': 'Подключаться при запуске', 'settings.autoConnectHint': 'Сразу включать VPN, когда открывается приложение',
    'settings.login': 'Запускать вместе с Windows', 'settings.loginHint': 'Приложение стартует свёрнутым в трей',
    'settings.tray': 'Сворачивать в трей при закрытии', 'settings.trayHint': 'Крестик прячет окно, VPN продолжает работать',
    'settings.subUpdate': 'Обновление подписок', 'settings.subUpdateHint': 'Как часто загружать свежий список серверов',
    'subupd.0': 'Вручную', 'subupd.3': 'Каждые 3 часа', 'subupd.12': 'Каждые 12 часов', 'subupd.24': 'Раз в сутки',
    'settings.connection': 'Соединение', 'settings.dns': 'DNS через VPN', 'settings.dnsHint': 'Защищённый DNS-over-HTTPS для заблокированных сайтов',
    'settings.ipv6Hint': 'Включите, только если ваш сервер и провайдер поддерживают IPv6',
    'settings.port': 'Порт локального прокси', 'settings.portHint': 'HTTP/SOCKS5 на 127.0.0.1 — можно указать в программах вручную',
    'settings.portBad': 'Порт должен быть от 1024 до 65535',
    'settings.stack': 'Сетевой стек TUN', 'settings.stackHint': 'Если в режиме «Весь трафик» что-то не работает, попробуйте другой',
    'stack.mixed': 'Смешанный (рекомендуется)', 'stack.system': 'Системный', 'stack.gvisor': 'gVisor',
    'settings.log': 'Подробность журнала', 'settings.logHint': 'Для поиска проблем',
    'log.warn': 'Только важное', 'log.info': 'Обычная', 'log.debug': 'Подробная',
    'settings.data': 'Папка с данными', 'settings.dataHint': 'Настройки, серверы и журнал ядра', 'settings.open': 'Открыть',

    // logs
    'logs.title': 'Журнал', 'logs.sub': 'Сообщения ядер sing-box и Xray. Подробность меняется в настройках.',
    'logs.copy': 'Скопировать', 'logs.clear': 'Очистить', 'logs.empty': 'Журнал пуст. Подключитесь, чтобы увидеть сообщения.',
    'logs.copied': 'Журнал скопирован',

    // service picker
    'picker.btn': 'Сервис', 'picker.btnTitle': 'Добавить сервис из базы (YouTube, Telegram…)',
    'picker.title': 'Сервисы: {list}', 'picker.remove': 'Убрать',
    'picker.text': 'Готовые списки из базы Karing. geosite — домены сервиса, geoip — IP-адреса сервиса или страны, acl — списки ACL4SSR. Программы вроде Telegram подключаются по IP-адресам — для них добавьте и geoip-список (например, geoip:telegram) или впишите программу в список программ. blocked@ru — сайты, заблокированные в России.',
    'picker.search': 'Поиск: youtube, telegram, openai…', 'picker.loading': 'Загружаю список сервисов…',
    'picker.popular': 'Популярные — или начните вводить название', 'picker.found': 'Найдено: {n}',
    'picker.none': 'Ничего не найдено', 'picker.count': 'Выбрано: {n}',
    'picker.stale': 'Не удалось обновить список сервисов, показан сохранённый',
    'err.catalog': 'Не удалось загрузить список сервисов: {e}',

    // site availability panel
    'check.title': 'Доступность сайтов', 'check.subVpn': 'Проверка идёт через VPN с вашими маршрутами — как у браузера.',
    'check.subDirect': 'VPN выключен — проверка идёт напрямую, без VPN.',
    'check.runAll': 'Проверить все', 'check.recheck': 'Проверить', 'check.remove': 'Убрать',
    'check.add': 'Добавить', 'check.placeholder': 'Сайт или адрес: example.com или https://example.com/path',
    'check.empty': 'Добавьте сайты, доступность которых хотите проверять.',
    'check.never': 'не проверялся', 'check.checking': 'проверяю…', 'check.ok': 'Доступен', 'check.httpError': 'Отвечает с ошибкой',
    'check.fail': 'Недоступен', 'check.viaVpn': 'через VPN', 'check.viaDirect': 'напрямую',
    'check.err.timeout': 'не отвечает', 'check.err.dns': 'домен не найден', 'check.err.reset': 'соединение сброшено',
    'check.err.refused': 'соединение отклонено', 'check.err.tls': 'ошибка TLS-сертификата', 'check.err.proxy': 'VPN не смог подключиться',
    'check.err.offline': 'нет сети', 'check.err.other': 'ошибка соединения',
    'err.checkUrl': 'Не похоже на адрес сайта', 'err.checkDup': 'Этот сайт уже в списке',

    // tray
    'tray.on': 'Подключено: {name}', 'tray.off': 'Отключено', 'tray.connect': 'Подключить', 'tray.disconnect': 'Отключить',
    'tray.open': 'Открыть окно', 'tray.quit': 'Выход',
    'tray.tipOn': 'karlik client — подключено', 'tray.tipOff': 'karlik client — отключено',

    // errors from the main process
    'err.noServer': 'Не выбран рабочий сервер', 'err.badLink': 'Неверная vless:// ссылка', 'err.badPort': 'Неверный порт',
    'err.noCore': 'Не найдено ядро: {path}', 'err.rulesets': 'Не удалось скачать списки правил ({names}). Маршрутизация по ним отключена.',
    'err.config': 'Ошибка конфигурации: {e}', 'err.coreExit': 'Ядро завершилось при запуске', 'err.coreTimeout': 'Ядро не ответило за 15 секунд',
    'err.coreCrash': 'Ядро остановилось: {e}', 'err.subHttp': 'Сервер подписки ответил {code}', 'err.subEmpty': 'В подписке нет поддерживаемых серверов',
    'err.subJson': 'Не удалось разобрать JSON подписки',
    'err.noXray': 'Не найдено ядро Xray. Установите его командой npm.cmd run fetch-xray и повторите подключение.',
    'err.xrayBridge': 'Не запущено соединение через Xray',
    'err.subNotFound': 'Подписка не найдена', 'err.timeout': 'Превышено время ожидания',
    'err.subUrl': 'Ссылка подписки должна начинаться с http:// или https://', 'err.subDup': 'Такая подписка уже добавлена',
    'err.qrScreen': 'QR-код на экране не найден. Откройте его крупнее и попробуйте ещё раз.', 'err.qrFile': 'На изображении не найден QR-код',
    'err.connectFirst': 'Сначала подключитесь', 'err.adminCanceled': 'Запуск с правами администратора отменён',
    'err.proxyOn': 'Не удалось включить системный прокси: {e}', 'err.proxyOff': 'Не удалось выключить системный прокси: {e}',
    'qr.title': 'Изображение с QR-кодом', 'qr.images': 'Изображения',
  };

  const en = {
    'nav.home': 'Home', 'nav.servers': 'Servers', 'nav.routing': 'Routing', 'nav.settings': 'Settings', 'nav.logs': 'Log',
    'win.minimize': 'Minimize', 'win.close': 'Close',

    'status.on': 'Connected', 'status.connecting': 'Connecting…', 'status.error': 'Connection failed', 'status.off': 'Disconnected',
    'status.tapToConnect': 'Click to connect',

    'home.addFirst': 'Add a server first', 'home.addServer': 'Add server',
    'home.speed': 'Speed', 'home.download': 'Download', 'home.upload': 'Upload',
    'home.mode': 'Mode', 'mode.proxy': 'System proxy', 'mode.tun': 'All traffic',
    'mode.proxyHint': 'Browsers and apps that use the system proxy go through the VPN.',
    'mode.tunHint': 'Traffic from every app and game goes through the VPN.', 'mode.tunNeedsAdmin': 'Requires administrator rights.',
    'home.routing': 'Routing',
    'preset.global': 'Everything via VPN', 'preset.direct': 'Only my list',
    'preset.globalHint': 'All traffic goes through the server, except your exceptions.',
    'preset.globalRuHint': 'All traffic via the server; Russian sites go direct.',
    'preset.directHint': 'Only sites and apps from your list use the VPN; everything else goes direct.',
    'home.realDelay': 'Test real latency', 'home.checking': 'Testing…',
    'home.speed': 'Download speed', 'home.speedHint': 'Via VPN, up to 8 MiB', 'home.speedResult': 'Download via VPN: {speed} Mbps',
    'servers.icmpNone': 'No ICMP reply', 'err.speedFailed': 'Could not measure download speed through the VPN.',
    'home.delayOk': 'Latency via VPN: {ms} ms', 'home.delayFail': 'Server is not responding',
    'home.autoAll': 'Auto — all servers', 'home.autoGroup': 'Auto — {name}', 'home.autoMeta': 'Fastest of {n} servers',

    'servers.title': 'Servers', 'servers.sub': 'Pick a server — the connection switches to it right away.',
    'servers.emptySub': 'Your servers, load-balancing groups and subscriptions will appear here.', 'servers.emptyTitle': 'No servers yet',
    'servers.emptyText': 'Copy a vless:// link or a subscription link and click “Paste from clipboard”.',
    'servers.fromClipboardShort': 'Paste from clipboard', 'servers.enterLinkShort': 'Enter link', 'servers.qrShort': 'QR on screen',
    'servers.subShort': 'Subscription', 'servers.search': 'Search by name or address', 'servers.pingAll': 'Ping all',
    'servers.updateSubs': 'Update subscriptions', 'servers.add': 'Add', 'servers.ping': 'Ping', 'servers.auto': 'Auto',
    'servers.autoTitle': 'Automatically use the fastest server', 'servers.update': 'Update',
    'servers.nothingFound': 'Nothing found', 'servers.subEmpty': 'This subscription has no servers',
    'servers.manual': 'My servers', 'servers.subscription': 'Subscription', 'servers.pingFail': 'down', 'ms': 'ms',
    'servers.balancer': 'Load balancing · {n} servers',
    'servers.countries': 'Exit countries', 'servers.allCountries': 'All countries', 'servers.countryCount': 'Servers and groups: {n}',
    'home.currentServer': 'Currently using', 'home.resolvingServer': 'Resolving the selected server…', 'home.autoOnConnect': 'A server will be selected when connected',
    'home.lastConnection': 'Last connection used', 'home.balancerHint': 'The load balancer may choose different servers for different connections.',
    'add.file': 'Import from file…', 'add.fileTypes': 'Subscriptions and configurations',
    'settings.xrayMissing': 'Xray is not installed',
    'sub.never': 'never updated', 'sub.justNow': 'updated just now', 'sub.minAgo': 'updated {n} min ago',
    'sub.hAgo': 'updated {n} h ago', 'sub.dAgo': 'updated {n} d ago', 'sub.error': 'Error: {e}',
    'sub.until': 'until {date}', 'sub.used': 'Used {used} of {total}',
    'unsupported.transport': 'The “{t}” transport is not supported by sing-box',
    'unsupported.reality-nopbk': 'The Reality link has no public key (pbk)',

    'add.clipboard': 'Paste from clipboard', 'add.manual': 'Enter link manually…', 'add.qrScreen': 'Scan QR code on screen',
    'add.qrFile': 'QR code from file…', 'add.sub': 'Add subscription…',
    'add.title': 'Add server', 'add.text': 'Paste an AmneziaWG key (vpn://), .conf profile, vless:// link, subscription URL or Xray JSON.',
    'err.awgProfile': 'Could not read a single-peer AmneziaWG profile.',
    'err.awgStart': 'Could not start AmneziaWG. Check the profile settings.',
    'err.noAwg': 'AmneziaWG core missing. Run npm.cmd run fetch-awg.',
    'add.added': 'Servers added: {n}', 'add.dupes': 'These servers are already in the list', 'add.none': 'No supported servers found',
    'add.skipped': 'Links skipped due to errors: {n}',
    'subdlg.title': 'New subscription', 'subdlg.text': 'Your VPN provider gives you the subscription link. Its servers will update automatically.',
    'subdlg.url': 'Link', 'subdlg.name': 'Name (optional)', 'subdlg.namePh': 'For example, “Work”',
    'subdlg.loading': 'Loading subscription…', 'subdlg.added': 'Subscription added: {n} servers', 'subdlg.failed': 'Could not load the subscription',
    'sub.updated': 'Subscription updated: {n} servers', 'sub.allUpdated': 'Subscriptions updated', 'sub.someFailed': 'Some subscriptions failed to update',

    'menu.rename': 'Rename', 'menu.copyLink': 'Copy link', 'menu.delete': 'Delete',
    'menu.note': 'Personal note', 'note.example': 'For example, Germany', 'note.saveFailed': 'Could not save the note',
    'menu.editSub': 'Edit subscription', 'menu.copySub': 'Copy subscription link', 'menu.deleteSub': 'Delete subscription',
    'rename.title': 'Rename server', 'copied': 'Link copied',
    'subedit.title': 'Subscription', 'subedit.name': 'Name', 'subedit.url': 'Link',
    'subdel.title': 'Delete subscription?', 'subdel.text': '“{name}” and all its servers will be removed.',
    'clearConfigs.button': 'Clear all', 'clearConfigs.title': 'Delete all configurations?',
    'clearConfigs.text': 'All servers and load-balancing groups ({servers}) and subscriptions ({subs}) will be deleted, including those hidden by filters. VPN will disconnect. App and routing settings will be kept. This cannot be undone.',
    'clearConfigs.confirm': 'Delete everything', 'clearConfigs.clearing': 'Deleting…', 'clearConfigs.done': 'All configurations deleted', 'clearConfigs.failed': 'Could not delete configurations',

    'dlg.ok': 'Done', 'dlg.cancel': 'Cancel', 'dlg.add': 'Add', 'dlg.save': 'Save', 'dlg.delete': 'Delete',
    'admin.title': 'Administrator rights required',
    'admin.text': '“All traffic” mode creates a virtual network adapter, which Windows only allows with administrator rights. Restart the app with them and connect right away?',
    'admin.restart': 'Restart',

    'routing.title': 'Routing', 'routing.sub': 'Decide what goes through the VPN and what goes direct. Changes apply immediately.',
    'routing.globalTitle': 'Everything via VPN', 'routing.globalText': 'All internet traffic goes through the server, except the exceptions you set below.',
    'routing.directTitle': 'Only my list via VPN', 'routing.directText': 'Only the sites and apps in your list use the VPN. Everything else goes direct.',
    'routing.ruDirect': 'Russian sites direct', 'routing.ruDirectHint': '.ru/.рф domains, Russian services and IP addresses bypass the VPN.',
    'routing.ads': 'Block ads', 'routing.adsHint': 'Blocks known advertising and tracking domains',
    'routing.vpnList': 'Sites via VPN',
    'routing.vpnListHint': 'Only these sites and services use the VPN. Domains or IPs, one per line; subdomains are included automatically.',
    'routing.directList': 'Sites direct',
    'routing.directListHint': 'Exceptions: these sites and services open without the VPN. Domains or IPs, one per line.',
    'routing.directProc': 'Apps direct', 'routing.directProcHint': '.exe file names. Handy for games and torrents. Works in “All traffic” mode and for apps that use the system proxy.',
    'routing.proxyProc': 'Apps via VPN', 'routing.proxyProcHint': '.exe file names, any case. Reliable in “All traffic” mode; in “System proxy” mode the app itself must use the system proxy.',
    'routing.lanNote': 'The local network (192.168.x.x, 10.x.x.x and other private addresses) always goes direct: your router, printers and network drives work without the VPN.',
    'routing.saved': 'Rules saved',

    'settings.title': 'Settings', 'settings.appVersion': 'karlik client {v}', 'settings.core': 'sing-box {v}', 'settings.coreMissing': 'core not found',
    'settings.admin': 'running as administrator',
    'settings.general': 'General', 'settings.language': 'Language', 'settings.languageHint': 'Interface language',
    'lang.auto': 'System default', 'lang.ru': 'Русский', 'lang.en': 'English',
    'settings.autoConnect': 'Connect on launch', 'settings.autoConnectHint': 'Turn the VPN on as soon as the app opens',
    'settings.login': 'Start with Windows', 'settings.loginHint': 'The app starts minimized to the tray',
    'settings.tray': 'Minimize to tray on close', 'settings.trayHint': 'The close button hides the window; the VPN keeps running',
    'settings.subUpdate': 'Subscription updates', 'settings.subUpdateHint': 'How often to fetch a fresh server list',
    'subupd.0': 'Manually', 'subupd.3': 'Every 3 hours', 'subupd.12': 'Every 12 hours', 'subupd.24': 'Once a day',
    'settings.connection': 'Connection', 'settings.dns': 'DNS via VPN', 'settings.dnsHint': 'Encrypted DNS-over-HTTPS for blocked sites',
    'settings.ipv6Hint': 'Enable only if your server and ISP support IPv6',
    'settings.port': 'Local proxy port', 'settings.portHint': 'HTTP/SOCKS5 on 127.0.0.1 — you can set it in apps manually',
    'settings.portBad': 'Port must be between 1024 and 65535',
    'settings.stack': 'TUN network stack', 'settings.stackHint': 'If something does not work in “All traffic” mode, try another one',
    'stack.mixed': 'Mixed (recommended)', 'stack.system': 'System', 'stack.gvisor': 'gVisor',
    'settings.log': 'Log detail', 'settings.logHint': 'For troubleshooting',
    'log.warn': 'Important only', 'log.info': 'Normal', 'log.debug': 'Verbose',
    'settings.data': 'Data folder', 'settings.dataHint': 'Settings, servers and core log', 'settings.open': 'Open',

    'logs.title': 'Log', 'logs.sub': 'Messages from sing-box and Xray. Change the detail level in Settings.',
    'logs.copy': 'Copy', 'logs.clear': 'Clear', 'logs.empty': 'The log is empty. Connect to see messages.',
    'logs.copied': 'Log copied',

    'picker.btn': 'Service', 'picker.btnTitle': 'Add a service from the database (YouTube, Telegram…)',
    'picker.title': 'Services: {list}', 'picker.remove': 'Remove',
    'picker.text': 'Ready-made lists from the Karing database. geosite — a service’s domains, geoip — IP ranges of a service or country, acl — ACL4SSR lists. Apps like Telegram connect by IP address — add a geoip list too (e.g. geoip:telegram) or put the app in the apps list. blocked@ru — sites blocked in Russia.',
    'picker.search': 'Search: youtube, telegram, openai…', 'picker.loading': 'Loading the service list…',
    'picker.popular': 'Popular — or start typing a name', 'picker.found': 'Found: {n}',
    'picker.none': 'Nothing found', 'picker.count': 'Selected: {n}',
    'picker.stale': 'Could not refresh the service list; showing the saved one',
    'err.catalog': 'Could not load the service list: {e}',

    'check.title': 'Site availability', 'check.subVpn': 'Checked through the VPN with your routing rules — like a browser.',
    'check.subDirect': 'VPN is off — checked directly, without the VPN.',
    'check.runAll': 'Check all', 'check.recheck': 'Check', 'check.remove': 'Remove',
    'check.add': 'Add', 'check.placeholder': 'Site or address: example.com or https://example.com/path',
    'check.empty': 'Add sites whose availability you want to check.',
    'check.never': 'not checked', 'check.checking': 'checking…', 'check.ok': 'Available', 'check.httpError': 'Responds with an error',
    'check.fail': 'Unavailable', 'check.viaVpn': 'via VPN', 'check.viaDirect': 'direct',
    'check.err.timeout': 'no response', 'check.err.dns': 'domain not found', 'check.err.reset': 'connection reset',
    'check.err.refused': 'connection refused', 'check.err.tls': 'TLS certificate error', 'check.err.proxy': 'VPN could not connect',
    'check.err.offline': 'no network', 'check.err.other': 'connection error',
    'err.checkUrl': 'That does not look like a site address', 'err.checkDup': 'This site is already in the list',

    'tray.on': 'Connected: {name}', 'tray.off': 'Disconnected', 'tray.connect': 'Connect', 'tray.disconnect': 'Disconnect',
    'tray.open': 'Open window', 'tray.quit': 'Quit',
    'tray.tipOn': 'karlik client — connected', 'tray.tipOff': 'karlik client — disconnected',

    'err.noServer': 'No working server selected', 'err.badLink': 'Invalid vless:// link', 'err.badPort': 'Invalid port',
    'err.noCore': 'Core not found: {path}', 'err.rulesets': 'Could not download rule lists ({names}). Routing by them is disabled.',
    'err.config': 'Configuration error: {e}', 'err.coreExit': 'The core exited during startup', 'err.coreTimeout': 'The core did not respond within 15 seconds',
    'err.coreCrash': 'The core stopped: {e}', 'err.subHttp': 'The subscription server returned {code}', 'err.subEmpty': 'The subscription has no supported servers',
    'err.subJson': 'Could not parse the subscription JSON',
    'err.noXray': 'Xray core not found. Install it with npm.cmd run fetch-xray and reconnect.',
    'err.xrayBridge': 'The Xray connection has not been started',
    'err.subNotFound': 'Subscription not found', 'err.timeout': 'Request timed out',
    'err.subUrl': 'The subscription link must start with http:// or https://', 'err.subDup': 'This subscription is already added',
    'err.qrScreen': 'No QR code found on screen. Make it larger and try again.', 'err.qrFile': 'No QR code found in the image',
    'err.connectFirst': 'Connect first', 'err.adminCanceled': 'Restart as administrator was canceled',
    'err.proxyOn': 'Could not enable the system proxy: {e}', 'err.proxyOff': 'Could not disable the system proxy: {e}',
    'qr.title': 'Image with a QR code', 'qr.images': 'Images',
  };

  const dicts = { ru, en };

  function resolveLang(setting, systemLocale) {
    if (setting === 'ru' || setting === 'en') return setting;
    return /^(ru|be|uk|kk)/i.test(systemLocale || '') ? 'ru' : 'en';
  }

  function translate(lang, key, params) {
    const d = dicts[lang] || ru;
    let s = d[key] ?? ru[key] ?? key;
    if (params) s = s.replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined ? params[k] : `{${k}}`));
    return s;
  }

  const api = { dicts, resolveLang, translate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.I18N = api;
})(typeof window !== 'undefined' ? window : globalThis);
