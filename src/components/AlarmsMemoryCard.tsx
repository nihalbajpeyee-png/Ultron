import { useState } from "react";
import { AlarmClock, Brain, CalendarPlus, Trash2, Plus } from "lucide-react";
import type { AlarmItem, MemoryItem } from "../types";
import { downloadAlarmIcs } from "../utils/deviceControl";

interface AlarmsMemoryCardProps {
  memories: MemoryItem[];
  alarms: AlarmItem[];
  onAddMemory: (text: string) => void;
  onDeleteMemory: (id: string) => void;
  onDeleteAlarm: (id: string) => void;
}

export function AlarmsMemoryCard({
  memories,
  alarms,
  onAddMemory,
  onDeleteMemory,
  onDeleteAlarm,
}: AlarmsMemoryCardProps) {
  const [newMem, setNewMem] = useState("");

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newMem.trim();
    if (!clean) return;
    onAddMemory(clean);
    setNewMem("");
  };

  return (
    <div className="space-y-4">
      {/* Memory (Yaddash) */}
      <section className="rounded-2xl border border-white/10 bg-[#15181E] p-4 lg:p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400">
            <Brain className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">
              Ultron Memory (Yaddash) · {memories.length}
            </h2>
            <p className="text-xs text-[#9CA3AF]">
              Chat mein bolein “Yaad rakho...” — Ultron ise hamesha yaad rakhega.
            </p>
          </div>
        </div>

        <form onSubmit={handleAdd} className="flex gap-2">
          <input
            type="text"
            maxLength={180}
            value={newMem}
            onChange={(e) => setNewMem(e.target.value)}
            placeholder="Kuch yaad dilane ke liye likhein..."
            className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0D0F12] px-3 text-xs text-white placeholder-[#6B7280] focus:border-amber-500/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!newMem.trim()}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl bg-amber-500 px-3.5 text-xs font-semibold text-[#0D0F12] hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Save</span>
          </button>
        </form>

        {memories.length === 0 ? (
          <p className="text-xs text-[#6B7280]">Abhi koi memory save nahi hai.</p>
        ) : (
          <div className="space-y-1.5">
            {memories.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#0D0F12] px-3 py-2 text-xs text-[#E5E7EB]"
              >
                <span className="min-w-0 flex-1">{m.text}</span>
                <button
                  type="button"
                  onClick={() => onDeleteMemory(m.id)}
                  aria-label="Delete memory"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#6B7280] hover:bg-white/10 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Scheduled Alarms & Reminders */}
      <section className="rounded-2xl border border-white/10 bg-[#15181E] p-4 lg:p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400">
            <AlarmClock className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">
              Alarms & Reminders · {alarms.length}
            </h2>
            <p className="text-xs text-[#9CA3AF]">
              Chat mein bolein “Parso subah 7 baje ka alarm set karo”. Phone band hone par bhi alert ke liye .ics file save karein.
            </p>
          </div>
        </div>

        {alarms.length === 0 ? (
          <p className="text-xs text-[#6B7280]">Abhi koi alarm set nahi hai.</p>
        ) : (
          <div className="space-y-2">
            {alarms.map((a) => (
              <div
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#0D0F12] px-3 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-white truncate">{a.label}</p>
                  <p className="text-[11px] text-amber-300 tabular-nums">
                    {new Date(a.triggerAt).toLocaleString("en-IN", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                    {a.fired ? " · Done" : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => downloadAlarmIcs(a)}
                    title="Add to Phone Calendar / Clock"
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-white/15 px-2 text-[11px] text-[#E5E7EB] hover:bg-white/10 cursor-pointer"
                  >
                    <CalendarPlus className="h-3.5 w-3.5 text-amber-400" />
                    <span>.ics</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteAlarm(a.id)}
                    aria-label="Delete alarm"
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[#6B7280] hover:bg-white/10 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
