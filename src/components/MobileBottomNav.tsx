import { FileEdit, FolderKanban, Network, Settings } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { MobileTab } from '../types/ui';

export function MobileBottomNav() {
  const mobileTab = useAppStore((s) => s.mobileTab);
  const setMobileTab = useAppStore((s) => s.setMobileTab);
  const setSettingsModalOpen = useAppStore((s) => s.setSettingsModalOpen);

  const items: Array<{ id: MobileTab; label: string; icon: React.ReactNode }> = [
    { id: 'notes', label: '노트 목록', icon: <FolderKanban className="h-5 w-5" /> },
    { id: 'editor', label: '빠른 메모', icon: <FileEdit className="h-5 w-5" /> },
    { id: 'graph', label: '그래프·검색', icon: <Network className="h-5 w-5" /> },
    { id: 'settings', label: '설정', icon: <Settings className="h-5 w-5" /> },
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur-md pb-safe">
      {items.map((item) => {
        const active = mobileTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              if (item.id === 'settings') {
                setSettingsModalOpen(true);
              } else {
                setMobileTab(item.id);
              }
            }}
            className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10.5px] font-medium transition-colors ${
              active ? 'text-[var(--accent-primary)] font-bold' : 'text-[var(--text-muted)]'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
