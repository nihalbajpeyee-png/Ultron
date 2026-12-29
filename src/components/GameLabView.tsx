import { useState, useEffect } from "react";
import {
  Gamepad2,
  Play,
  Code2,
  Copy,
  Check,
  Download,
  Trash2,
  Loader2,
  WifiOff,
  RotateCcw,
  FileCode2,
} from "lucide-react";
import type { SavedGame } from "../types";

interface GameLabViewProps {
  isOnline: boolean;
  games: SavedGame[];
  initialPrompt: string;
  onConsumeInitialPrompt: () => void;
  onSaveGame: (game: SavedGame) => void;
  onDeleteGame: (id: string) => void;
}

const STARTER_IDEAS = [
  "Subway runner game with trains, coins, jump & slide",
  "Scientific calculator app with history & dark UI",
  "Cricket tap batting game with 6s, 4s and wickets",
  "Daily To-Do & Study Timer app saved locally",
];

function buildApkReadme(title: string, slug: string): string {
  return `# ${title}

Built with **Ultron AI — App & Game Lab** (Created by NIHAL BAJPEYEE · 25/12/2026).

## How to upload to GitHub & automatically get an Android APK

1. Create a new GitHub repository and upload:
   - \`${slug}.html\` renamed to \`www/index.html\`
   - \`build-apk.yml\` saved at \`.github/workflows/build-apk.yml\`
2. Push or open the **Actions** tab in your GitHub repository.
3. Wait ~2–3 minutes — GitHub builds your Android APK automatically!
4. Download the **app-debug-apk** artifact right from GitHub Actions and install it on your phone.

Manual local option:
\`\`\`bash
npm init -y
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap init "${title}" "com.nihalbajpeyee.${slug.replace(/[^a-z0-9]/g, "") || "ultronapp"}" --web-dir www
npx cap add android
npx cap sync android
\`\`\`
`;
}

function buildGithubApkWorkflow(title: string, slug: string): string {
  const pkg = `com.nihalbajpeyee.${slug.replace(/[^a-z0-9]/g, "") || "ultronapp"}`;
  return `name: Build Android APK

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build-apk:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: 20

      - name: Setup Java 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17

      - name: Setup Android SDK
        uses: android-actions/setup-android@v3

      - name: Wrap web app with Capacitor & build APK
        run: |
          mkdir -p www
          if [ -f index.html ] && [ ! -f www/index.html ]; then cp index.html www/index.html; fi
          if [ ! -f package.json ]; then npm init -y; fi
          npm install @capacitor/core @capacitor/cli @capacitor/android
          npx cap init "${title.replace(/"/g, "")}" "${pkg}" --web-dir www
          npx cap add android
          npx cap sync android
          cd android && chmod +x gradlew && ./gradlew assembleDebug

      - name: Upload downloadable APK
        uses: actions/upload-artifact@v4
        with:
          name: ${slug}-android-apk
          path: android/app/build/outputs/apk/debug/app-debug.apk
`;
}

export function GameLabView({
  isOnline,
  games,
  initialPrompt,
  onConsumeInitialPrompt,
  onSaveGame,
  onDeleteGame,
}: GameLabViewProps) {
  const [prompt, setPrompt] = useState("");
  const [tweakPrompt, setTweakPrompt] = useState("");
  const [activeGameId, setActiveGameId] = useState<string | null>(games[0]?.id ?? null);
  const [panel, setPanel] = useState<"play" | "code">("play");
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const activeGame = games.find((g) => g.id === activeGameId) ?? games[0] ?? null;

  useEffect(() => {
    if (initialPrompt) {
      setPrompt(initialPrompt);
      onConsumeInitialPrompt();
    }
  }, [initialPrompt, onConsumeInitialPrompt]);

  const generateAppOrGame = async (requestText: string, existingHtml?: string) => {
    const clean = requestText.trim();
    if (!clean) return;
    if (!isOnline) {
      setError("Net band hai. App ya game banane ke liye internet data ON karein.");
      return;
    }

    setBuilding(true);
    setError(null);
    try {
      const res = await fetch("/api/build-game", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: clean,
          existingHtml,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Generate nahi ho paaya. Dubara try karein.");
        return;
      }

      const newGame: SavedGame = {
        id: `app_${Date.now()}`,
        title: data.title,
        summary: data.summary,
        controls: data.controls,
        prompt: clean,
        html: data.html,
        createdAt: Date.now(),
      };
      onSaveGame(newGame);
      setActiveGameId(newGame.id);
      setPanel("play");
      setReloadKey((k) => k + 1);
      if (existingHtml) {
        setTweakPrompt("");
      } else {
        setPrompt("");
      }
    } catch {
      setError("Server se connect nahi ho paaya. Network check karein.");
    } finally {
      setBuilding(false);
    }
  };

  const getSlug = (title: string) =>
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "ultron-app";

  const handleCopyCode = async () => {
    if (!activeGame) return;
    try {
      await navigator.clipboard.writeText(activeGame.html);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const triggerDownload = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleDownloadHtml = () => {
    if (!activeGame) return;
    triggerDownload(activeGame.html, `${getSlug(activeGame.title)}.html`, "text/html;charset=utf-8");
  };

  const handleDownloadApkWorkflow = () => {
    if (!activeGame) return;
    const slug = getSlug(activeGame.title);
    triggerDownload(buildGithubApkWorkflow(activeGame.title, slug), "build-apk.yml", "text/yaml;charset=utf-8");
  };

  const handleDownloadApkGuide = () => {
    if (!activeGame) return;
    const slug = getSlug(activeGame.title);
    triggerDownload(buildApkReadme(activeGame.title, slug), `${slug}-GITHUB-APK-GUIDE.md`, "text/markdown;charset=utf-8");
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header + Generator bar */}
      <div className="border-b border-white/10 px-4 py-4 lg:px-8">
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h1 className="font-display text-xl font-semibold text-white lg:text-2xl">
                App & Game Lab
              </h1>
              <p className="text-sm text-[#9CA3AF]">
                Koi bhi game ya utility app likho — Ultron coding karke live preview aur downloadable HTML file bana dega.
              </p>
            </div>
            {!isOnline && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400">
                <WifiOff className="h-3.5 w-3.5" />
                Offline
              </span>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              generateAppOrGame(prompt);
            }}
            className="mt-4 flex flex-col gap-2.5 sm:flex-row"
          >
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. Ek calculator app banao, ya Subway Runner game..."
              className="min-h-[46px] flex-1 rounded-xl border border-white/10 bg-[#15181E] px-4 text-sm text-white placeholder-[#6B7280] focus:border-amber-500/60 focus:outline-none"
            />
            <button
              type="submit"
              disabled={building || !prompt.trim() || !isOnline}
              className="inline-flex min-h-[46px] shrink-0 items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 text-sm font-semibold text-[#0D0F12] transition-colors hover:bg-amber-400 disabled:opacity-45 whitespace-nowrap cursor-pointer"
            >
              {building ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Building...</span>
                </>
              ) : (
                <>
                  <Gamepad2 className="h-4 w-4" />
                  <span>Build Now</span>
                </>
              )}
            </button>
          </form>

          {!activeGame && (
            <div className="mt-3 flex flex-wrap gap-2">
              {STARTER_IDEAS.map((idea) => (
                <button
                  key={idea}
                  type="button"
                  onClick={() => setPrompt(idea)}
                  className="min-h-[34px] rounded-lg border border-white/10 bg-[#15181E] px-3 text-xs text-[#D1D5DB] transition-colors hover:border-amber-500/40 hover:text-white cursor-pointer"
                >
                  {idea}
                </button>
              ))}
            </div>
          )}

          {error && <p className="mt-3 text-xs font-medium text-rose-400">{error}</p>}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 lg:px-8">
        <div className="mx-auto grid max-w-6xl gap-5 lg:grid-cols-[1fr_280px]">
          {/* Preview / Code Area */}
          <div className="flex min-h-[480px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#15181E]">
            {activeGame ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-base font-semibold text-white">
                      {activeGame.title}
                    </h2>
                    <p className="truncate text-xs text-[#9CA3AF]">{activeGame.controls}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="flex items-center rounded-lg bg-[#0D0F12] p-0.5">
                      <button
                        type="button"
                        onClick={() => setPanel("play")}
                        className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          panel === "play"
                            ? "bg-[#222731] text-white"
                            : "text-[#9CA3AF] hover:text-white"
                        }`}
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>Run</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPanel("code")}
                        className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          panel === "code"
                            ? "bg-[#222731] text-white"
                            : "text-[#9CA3AF] hover:text-white"
                        }`}
                      >
                        <Code2 className="h-3.5 w-3.5" />
                        <span>Code</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setReloadKey((k) => k + 1)}
                      aria-label="Restart preview"
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-[#D1D5DB] hover:bg-white/10 hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {panel === "play" ? (
                  <div className="relative flex-1 min-h-[420px] bg-[#0A0C0F]">
                    <iframe
                      key={`${activeGame.id}-${reloadKey}`}
                      title={activeGame.title}
                      srcDoc={activeGame.html}
                      sandbox="allow-scripts"
                      className="h-[460px] w-full border-0 lg:h-[520px]"
                    />
                  </div>
                ) : (
                  <div className="flex flex-1 flex-col bg-[#0A0C0F]">
                    <div className="flex flex-wrap items-center justify-end gap-2 border-b border-white/10 px-3 py-2">
                      <button
                        type="button"
                        onClick={handleCopyCode}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/10 px-3 text-xs font-medium text-[#D1D5DB] hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        {copied ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copied ? "Copied" : "Copy HTML"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadHtml}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-xs font-semibold text-[#0D0F12] hover:bg-amber-400 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download HTML</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadApkWorkflow}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/15 cursor-pointer"
                      >
                        <FileCode2 className="h-3.5 w-3.5" />
                        <span>GitHub APK Workflow</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadApkGuide}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/10 px-3 text-xs font-medium text-[#D1D5DB] hover:bg-white/10 cursor-pointer"
                      >
                        <FileCode2 className="h-3.5 w-3.5" />
                        <span>Guide</span>
                      </button>
                    </div>
                    <pre className="h-[420px] overflow-auto p-4 font-mono text-xs leading-relaxed text-[#E5E7EB] lg:h-[480px]">
                      <code>{activeGame.html}</code>
                    </pre>
                  </div>
                )}

                {/* Quick Download strip below preview */}
                {panel === "play" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#12151B] px-3.5 py-2.5 text-xs text-[#9CA3AF]">
                    <span>Files ready — pehle HTML download karein, phir GitHub Actions se APK banayein</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadHtml}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-xs font-semibold text-[#0D0F12] hover:bg-amber-400 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>HTML File</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadApkWorkflow}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-white/10 px-3 text-xs font-medium text-white hover:bg-white/15 cursor-pointer"
                      >
                        <FileCode2 className="h-3.5 w-3.5" />
                        <span>APK Workflow (.yml)</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadApkGuide}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-white/10 px-3 text-xs font-medium text-[#D1D5DB] hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        <FileCode2 className="h-3.5 w-3.5" />
                        <span>Guide</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Tweak existing creation */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    generateAppOrGame(tweakPrompt, activeGame.html);
                  }}
                  className="flex flex-col gap-2 border-t border-white/10 p-3 sm:flex-row"
                >
                  <input
                    type="text"
                    value={tweakPrompt}
                    onChange={(e) => setTweakPrompt(e.target.value)}
                    placeholder="Isse aur behtar banao: e.g. dark mode, sound ya extra level add karo..."
                    className="min-h-[42px] flex-1 rounded-lg border border-white/10 bg-[#0D0F12] px-3 text-xs text-white placeholder-[#6B7280] focus:border-amber-500/60 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={building || !tweakPrompt.trim() || !isOnline}
                    className="inline-flex min-h-[42px] shrink-0 items-center justify-center rounded-lg border border-amber-500/40 px-4 text-xs font-semibold text-amber-300 transition-colors hover:bg-amber-500/15 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                  >
                    Update
                  </button>
                </form>
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-[#0D0F12] text-amber-400">
                  <Gamepad2 className="h-7 w-7" />
                </div>
                <h2 className="font-display text-lg font-semibold text-white">
                  Build any App or Game
                </h2>
                <p className="max-w-sm text-sm text-[#9CA3AF]">
                  Upar koi bhi app (calculator, to-do, timer, quiz) ya game (Subway Runner, Cricket, Snake) likho — Ultron live preview aur downloadable code bana dega.
                </p>
              </div>
            )}
          </div>

          {/* Saved Library */}
          <aside className="flex flex-col gap-3">
            <h3 className="text-xs font-medium tracking-wide text-[#9CA3AF]">
              Saved Apps & Games · {games.length}
            </h3>
            {games.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-[#15181E] p-4 text-xs text-[#9CA3AF]">
                Abhi koi app ya game save nahi hua hai.
              </div>
            ) : (
              <div className="space-y-2">
                {games.map((g) => {
                  const selected = activeGame?.id === g.id;
                  return (
                    <div
                      key={g.id}
                      className={`group flex items-start justify-between gap-2 rounded-xl border p-3 transition-colors ${
                        selected
                          ? "border-amber-500/50 bg-amber-500/10"
                          : "border-white/10 bg-[#15181E] hover:border-white/20"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveGameId(g.id);
                          setPanel("play");
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <p className="truncate text-sm font-medium text-white">{g.title}</p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-[#9CA3AF]">{g.summary}</p>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteGame(g.id)}
                        aria-label={`Delete ${g.title}`}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#6B7280] transition-colors hover:bg-white/10 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
