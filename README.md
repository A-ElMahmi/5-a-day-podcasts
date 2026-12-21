# 5-a-day Podcasts

**Turn the articles you save into a podcast you'll actually have time to listen to.**

🚀 [Try the live app](https://five-a-day-podcasts.onrender.com/) (For demo, use `hello@elevenlabs.io` account)

🌐 Download the chrome extension from the [Github artifact](https://github.com/A-ElMahmi/5-a-day-podcasts/actions/runs/50839501826/artifacts/17454493315)

![5-a-day Podcasts web player, episode history and article archive](screenshots/home-podcast-paused-elevenlabs-podcast.png)

## The idea
4-a-day Podcasts is a Chrome extension and mobile-friendly web app that turns up to five articles into a personalised podcast featuring a host, an expert and AI-generated theme music.

It's easy to open a dozen interesting articles during the day and find little time to read them. Podcasts fit naturally into commutes, walks and other moments when reading is impractical.

5-a-day Podcasts brings the convenience of podcasts to your own reading list. Choose the sources that matter to you and get a conversational briefing that connects related stories, explains why they matter and brings together different perspectives. A typical episode is around 6–10 minutes long.


## How it works

1. **Save** articles as you browse using the Chrome extension, or paste links directly into the web app.
2. **Choose** up to 5 articles from your reading list and generate an episode.
3. **Listen** on your phone, revisit previous episodes and open the original articles whenever you want to dig deeper.

| Save from Chrome | Choose your stories |
| --- | --- |
| ![Chrome extension saving an article about ElevenLabs](screenshots/chrome-extension-article-elevenlabs.png) | ![Selecting articles for podcast generation](screenshots/home-2-selected.png) |

## Powered by ElevenLabs

ElevenLabs is central to the listening experience. It gives the podcast a recognisable sound across episodes through both speech and music generation.

- **Two distinct voices.** Eleven v4 brings a curious host (Jade) and a knowledgeable expert (Lawrence) to life.
- **Expressive delivery.** Audio tags introduce curiosity, surprise, concern and occasional laughter where the conversation calls for them.
- **Original theme music.** The intro and outro use a theme generated with ElevenLabs Music. FFmpeg blends the theme with the dialogue.

## Under the hood


| Layer | Technology |
| --- | --- |
| Web app | React, Vite, Bootstrap |
| Browser extension | Chrome Manifest V3, Mozilla Readability |
| Backend | Node.js, Express |
| Script generation | OpenAI Responses API |
| Voice and music | ElevenLabs |
| Audio processing | FFmpeg |
| Data and audio storage | MongoDB, GridFS |
| Hosting | Render |

## Run locally

You'll need Node.js 22+, FFmpeg and ffprobe on your PATH, a MongoDB database, and OpenAI and ElevenLabs API keys.

```bash
npm run install:all
```

Create `backend/.env` and add your own credentials.

```dotenv
MONGODB_URI=your_mongodb_connection_string
OPENAI_API_KEY=your_openai_api_key
ELEVEN_LABS_API_KEY=your_elevenlabs_api_key
```

Start the API and web app.

```bash
npm run dev
```

Open the local Vite URL (typically `http://localhost:5173`).

### Install the Chrome extension

```bash
# Connect to your local API
npm run build:extension
```

Open `chrome://extensions`, enable **Developer mode**, select **Load unpacked** and choose `extension/dist`. Use the same email address in the extension and web app to access your saved articles.
