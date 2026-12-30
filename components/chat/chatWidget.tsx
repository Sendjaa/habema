'use client';

import { useState, useRef } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import type { DeepChat as DeepChatElement } from 'deep-chat';

const DeepChat = dynamic(
  () => import('deep-chat-react').then((mod) => mod.DeepChat),
  { ssr: false }
);

const QUICK_PROMPTS = [
  'Cek stok tenda 4P',
  'Jadwal Open Trip terdekat',
  'Lokasi & jam cabang',
  'Syarat & jaminan sewa',
];

export default function HabemaChatWidget() {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const chatRef = useRef<DeepChatElement>(null);

  if (pathname === '/admin' || pathname?.startsWith('/admin/')) return null;

  const handleQuickPrompt = (text: string) => {
    if (chatRef.current?.submitUserMessage) {
      chatRef.current.submitUserMessage({ text });
    }
  };

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-3 font-sans">
      {isOpen && (
        <div id="habema-chat-panel" className="w-[min(390px,calc(100vw-2.5rem))] bg-white border border-neutral-200 rounded-xl overflow-hidden shadow-sm flex flex-col">
          {/* Header Terstruktur */}
          <div className="px-4 py-3 bg-neutral-50 border-b border-neutral-200 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="w-2 h-2 rounded-full bg-emerald-600" />
              <div>
                <p className="text-xs font-semibold text-neutral-900 tracking-tight leading-none">
                  Asisten Habema Outdoor
                </p>
              </div>
            </div>
            <button
              onClick={() => setIsOpen(false)}
              aria-label="Tutup chat"
              className="text-xs font-medium text-neutral-500 hover:text-neutral-900 px-2 py-1 rounded border border-transparent hover:border-neutral-200 transition-colors"
            >
              Tutup
            </button>
          </div>

          {/* Area Chat Utama */}
          <DeepChat
            ref={chatRef}
            connect={{ url: '/api/chat', method: 'POST' }}
            browserStorage={{ key: 'habema-chat-v1', maxMessages: 30 }}
            introMessage={{
              text: 'Halo. Tanyakan ketersediaan alat sewa, tarif cabang, atau kuota Open Trip.',
            }}
            style={{
              width: '100%',
                height: 'min(410px, calc(100dvh - 12rem))',
              border: 'none',
              backgroundColor: '#ffffff',
              fontSize: '13.5px',
            }}
            messageStyles={{
              default: {
                shared: {
                  bubble: {
                    borderRadius: '10px',
                    padding: '10px 13px',
                    lineHeight: '1.45',
                    maxWidth: '84%',
                  },
                },
                user: {
                  bubble: {
                    backgroundColor: '#171717',
                    color: '#ffffff',
                  },
                },
                ai: {
                  bubble: {
                    backgroundColor: '#f5f5f5',
                    color: '#171717',
                    border: '1px solid #e5e5e5',
                  },
                },
              },
            }}
            textInput={{
              styles: {
                container: {
                  borderTop: '1px solid #e5e5e5',
                  backgroundColor: '#ffffff',
                  padding: '8px 10px',
                  boxShadow: 'none',
                  borderRadius: '0px',
                },
                text: {
                  fontSize: '13.5px',
                  color: '#171717',
                },
              },
              placeholder: {
                text: 'Tulis pertanyaan...',
                style: { color: '#a3a3a3' },
              },
            }}
            submitButtonStyles={{
              submit: {
                container: {
                  default: {
                    backgroundColor: '#ea580c',
                    borderRadius: '8px',
                    padding: '6px',
                  },
                  hover: {
                    backgroundColor: '#c2410c',
                  },
                },
                svg: {
                  styles: {
                    default: {
                      filter: 'brightness(0) invert(1)',
                    },
                  },
                },
              },
            }}
          />

          {/* Quick Prompt Bar */}
          <div className="px-3 py-2.5 bg-neutral-50 border-t border-neutral-200 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => handleQuickPrompt(prompt)}
                className="shrink-0 text-[11px] font-medium text-neutral-700 bg-white hover:bg-neutral-100 border border-neutral-200 rounded-md px-2.5 py-1 transition-colors"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Trigger Button */}
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={isOpen ? 'habema-chat-panel' : undefined}
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex items-center gap-2 bg-neutral-900 hover:bg-neutral-800 text-white border border-neutral-700 px-4 py-2.5 rounded-full text-xs font-medium tracking-tight transition-colors"
      >
        <span className="w-2 h-2 rounded-full bg-orange-500" />
        <span>{isOpen ? 'Sembunyikan Bantuan' : 'Tanya CS Habema'}</span>
      </button>
    </div>
  );
}
