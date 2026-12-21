# 5-a-day Podcasts Chrome extension

Build the unpacked extension for local development:

```sh
npm run build:extension
```

For a deployed API, pass its origin to the build command:

```sh
npm run build:extension -- https://five-a-day-podcasts.onrender.com
```

Open `chrome://extensions`, enable Developer mode, select **Load unpacked**, and choose `extension/dist`.

The extension reads article text from the active tab only after the user opens the popup. It stores the email in Chrome local extension storage and sends it to the existing email-based API.
