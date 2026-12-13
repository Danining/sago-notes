import {
  CheckSquare,
  EyeOff,
  FileText,
  Heading2,
  HelpCircle,
  ImagePlus,
  List,
  Mic,
  PenTool,
  Sigma,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { BlockType } from '../types/note';

interface MobileQuickToolbarProps {
  keyboardInset: number;
  onInsertBlock: (type: BlockType) => void;
}

export function MobileQuickToolbar({ keyboardInset, onInsertBlock }: MobileQuickToolbarProps) {
  const penToolbarVisible = useAppStore((s) => s.penConfig.toolbarVisible);
  const togglePenToolbar = useAppStore((s) => s.togglePenToolbar);

  const bottomOffset = keyboardInset > 0 ? keyboardInset : 58;

  const buttons: Array<{ label: string; icon: React.ReactNode; action: () => void; active?: boolean }> = [
    { label: '제목', icon: <Heading2 className="h-4 w-4" />, action: () => onInsertBlock('heading2') },
    { label: '체크', icon: <CheckSquare className="h-4 w-4" />, action: () => onInsertBlock('todo') },
    { label: '기호', icon: <List className="h-4 w-4" />, action: () => onInsertBlock('bulletList') },
    { label: '수식', icon: <Sigma className="h-4 w-4" />, action: () => onInsertBlock('math') },
    { label: '그림판', icon: <PenTool className="h-4 w-4" />, action: () => onInsertBlock('sketch') },
    { label: 'PDF', icon: <FileText className="h-4 w-4" />, action: () => onInsertBlock('pdf') },
    { label: '이미지', icon: <ImagePlus className="h-4 w-4" />, action: () => onInsertBlock('image') },
    { label: '음성', icon: <Mic className="h-4 w-4" />, action: () => onInsertBlock('audio') },
    { label: '퀴즈', icon: <HelpCircle className="h-4 w-4" />, action: () => onInsertBlock('quiz') },
    { label: '가리기', icon: <EyeOff className="h-4 w-4" />, action: () => onInsertBlock('clozeBlock') },
    {
      label: '펜',
      icon: <PenTool className="h-4 w-4" />,
      action: togglePenToolbar,
      active: penToolbarVisible,
    },
  ];

  return (
    <div
      style={{ bottom: `${bottomOffset}px` }}
      className="fixed left-0 right-0 z-30 flex items-center gap-1 overflow-x-auto border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/95 backdrop-blur-md px-2 py-1.5"
    >
      {buttons.map((b) => (
        <button
          key={b.label}
          type="button"
          onClick={b.action}
          className={`flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors ${
            b.active
              ? 'bg-[var(--accent-primary)] text-white'
              : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] active:scale-95'
          }`}
        >
          {b.icon}
          <span>{b.label}</span>
        </button>
      ))}
    </div>
  );
}
