# Aurix — complete redesign

## Files
- `index.html` — new application structure and navigation.
- `style.css` — complete visual system and responsive layouts.
- `script.js` — existing music logic and integrations.

## What changed
The interface has been rebuilt rather than recolored: desktop uses a left navigation rail and a centered content column; mobile uses a compact header and bottom navigation. The home screen has a redesigned hero, a large personal-radio feature, editorial section tabs, a new search area, and a two-column catalogue on wider screens. The full-screen player, lyrics view, settings sheets, and mini-player have a matching dark visual system with deep blue/violet gradients.

## Features retained
- Jamendo search and new releases.
- Genre-based "Моя волна" using Jamendo's available catalogue.
- Local audio files in IndexedDB.
- Adding direct audio URLs, favourites, and playlists.
- Full-screen playback controls and LRCLIB lyrics lookup.

## Launch
1. Replace the old project files with all four files from this archive.
2. Deploy the folder to the same HTTPS hosting used by your Telegram Mini App.
3. If Telegram still displays an old copy, close the Mini App completely and reopen it. The CSS and JavaScript URLs include `?v=3` to reduce stale-cache issues.

## Important limitations
- Jamendo does not provide a complete catalogue of commercial chart hits.
- "Моя волна" currently selects available Jamendo tracks using chosen genres; favourite artist names are saved as preferences but are not yet used to filter the API results.
- Playback and Telegram/iOS behavior must be tested in the actual deployed Mini App; local syntax validation does not guarantee every remote stream is playable.


## Громкость и эквалайзер
- Громкость регулируется в мини-плеере и на полноэкранном экране.
- В меню добавлен пяти полосный эквалайзер (60, 230, 910, 3600, 14000 Гц), пресеты и переключатель включения.
- Настройки сохраняются на устройстве. Эквалайзер работает через Web Audio API; если браузер или аудиопоток не поддерживает обработку, обычное воспроизведение остаётся доступным.


## Дополнительный музыкальный источник — Audius
- В боковом меню добавлен пункт «Источники музыки».
- Вставь бесплатный Audius API Key в соответствующее поле. Ключ хранится локально в браузере через localStorage.
- Поиск, «Моя волна» и «Новое» запрашивают Jamendo и Audius параллельно, если Audius подключён.
- Треки Audius воспроизводятся через официальный stream endpoint. Для потокового запроса приложение получает redirect URL с помощью fetch и передаёт его аудиоплееру.
- API Secret и Bearer Token в клиентское приложение не добавляются. API Key предназначен для клиентских запросов; Bearer Token нельзя публиковать в браузерном коде.
- Если ключ не задан или Audius недоступен, Jamendo продолжает работать самостоятельно.
- Audius API docs: https://docs.audius.co/api/ . Free API key: https://api.audius.co/plans .


### Быстрый доступ к источникам музыки
Кнопка «◎» в верхней панели открывает настройки источников музыки на телефоне и компьютере. На широком экране также доступен пункт в боковом меню.
