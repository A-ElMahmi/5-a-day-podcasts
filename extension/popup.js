const api = async (path, email, options = {}) => {
  const response = await fetch(`${DAILY_AUDIO_API}/api${path}`, {
    ...options,
    credentials: "omit",
    headers: { "Content-Type": "application/json", "x-account-email": email, ...options.headers },
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return response.status === 204 ? null : response.json();
};

const signIn = document.querySelector("#sign-in");
const articlePanel = document.querySelector("#article");
const message = document.querySelector("#message");
const action = document.querySelector("#toggle-article");
const signInButton = signIn.querySelector("button[type=submit]");
document.querySelector("#home-link").href = DAILY_AUDIO_API;
let email = "";
let article = null;
let savedArticle = null;
let loading = false;

function showMessage(text, isError = false) {
  message.textContent = text;
  message.classList.toggle("error", isError);
}

function setButtonLoading(button, label, isLoading) {
  button.disabled = isLoading;
  button.innerHTML = isLoading
    ? `<span class="spinner" aria-hidden="true"></span>${label}`
    : label;
}

async function loadArticle() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url || !/^https?:/.test(tab.url)) {
    throw new Error("Open a public article page to use 5-a-day Podcasts.");
  }
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ["vendor/Readability.js"],
  });
  const parsed = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => ({
      title: document.title.trim(),
      url: location.href,
      content: new Readability(document.cloneNode(true)).parse()?.textContent?.trim() || "",
    }),
  });
  const captured = parsed[0]?.result;
  if (!captured?.content || captured.content.length < 100) {
    throw new Error("Could not find readable article text on this page.");
  }
  return { ...captured, content: captured.content.slice(0, 1000000) };
}

async function showSignedIn() {
  loading = true;
  action.disabled = true;
  article = null;
  savedArticle = null;
  showMessage("");
  signIn.classList.add("hidden");
  articlePanel.classList.remove("hidden");
  document.querySelector("#logout").classList.remove("hidden");
  document.querySelector("#account-email").textContent = email;
  try {
    article = await loadArticle();
    document.querySelector("#article-title").textContent = article.title || new URL(article.url).hostname;
    document.querySelector("#article-host").textContent = new URL(article.url).hostname.replace(/^www\./, "");
    const account = await api("/account", email);
    savedArticle = account.articles.find(item => new URL(item.url).href === new URL(article.url).href) || null;
    action.textContent = savedArticle ? "Remove article" : "Add article";
    action.disabled = false;
  }
  catch (error) {
    showMessage(error.message, true);
    action.disabled = true;
  }
  finally {
    loading = false;
  }
}

signIn.addEventListener("submit", async (event) => {
  event.preventDefault();
  email = new FormData(signIn).get("email").trim().toLowerCase();
  action.disabled = true;
  setButtonLoading(signInButton, "Signing in…", true);
  try {
    await api("/session", email, { method: "POST", body: JSON.stringify({ email }) });
    await chrome.storage.local.set({ email });
    await showSignedIn();
  }
  catch (error) {
    showMessage(error.message, true);
  }
  finally {
    setButtonLoading(signInButton, "Continue", false);
  }
});

document.querySelector("#logout").addEventListener("click", async () => {
  await chrome.storage.local.remove("email");
  email = "";
  article = null;
  savedArticle = null;
  articlePanel.classList.add("hidden");
  document.querySelector("#logout").classList.add("hidden");
  signIn.classList.remove("hidden");
  showMessage("");
});

action.addEventListener("click", async () => {
  if (loading || !email || !article) {
    return;
  }
  const savedLabel = savedArticle ? "Remove article" : "Add article";
  setButtonLoading(action, savedArticle ? "Removing…" : "Saving…", true);
  showMessage("");
  try {
    if (savedArticle) {
      await api(`/articles/${encodeURIComponent(savedArticle.id)}`, email, { method: "DELETE" });
      savedArticle = null;
      showMessage("Article removed from your queue.");
    }
    else {
      savedArticle = await api("/articles", email, {
        method: "POST",
        body: JSON.stringify({ url: article.url, title: article.title, content: article.content }),
      });
      showMessage("Article saved to your queue.");
    }
    setButtonLoading(action, savedArticle ? "Remove article" : "Add article", false);
  }
  catch (error) {
    setButtonLoading(action, savedLabel, false);
    showMessage(error.message, true);
  }
  finally {
    action.disabled = false;
  }
});

chrome.storage.local.get("email").then((result) => {
  email = result.email || "";
  if (email) {
    showSignedIn();
  }
  else {
    signIn.classList.remove("hidden");
  }
});
