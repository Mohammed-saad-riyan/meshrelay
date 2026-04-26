import { cn } from '@/lib/utils'
import { useAppStore } from '@/stores/appStore'
import { useMessageStore } from '@/stores/messageStore'
import type { AppScreen } from '@/types'
import {
  Newspaper,
  AlertTriangle,
  QrCode,
  MessageSquare,
  Settings
} from 'lucide-react'

interface NavItem {
  id: AppScreen
  label: string
  icon: typeof Newspaper
  badge?: number
}

export function Navigation() {
  const { currentScreen, setScreen } = useAppStore()
  const { messages } = useMessageStore()

  // Count unread DMs (simplified - just count DMs for now)
  const dmCount = messages.filter(m => m.type === 'dm').length

  const navItems: NavItem[] = [
    { id: 'feed', label: 'News', icon: Newspaper },
    { id: 'alerts', label: 'Alerts', icon: AlertTriangle },
    { id: 'qr', label: 'QR', icon: QrCode },
    { id: 'dm', label: 'Messages', icon: MessageSquare, badge: dmCount > 0 ? dmCount : undefined },
  ]

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 border-t border-[hsl(var(--border))] bg-[hsl(var(--background))]/95 backdrop-blur safe-bottom">
      <div className="mx-auto flex max-w-lg items-center justify-around py-2">
        {navItems.map((item) => {
          const Icon = item.icon
          const isActive = currentScreen === item.id

          return (
            <button
              key={item.id}
              onClick={() => setScreen(item.id)}
              className={cn(
                'relative flex flex-col items-center gap-1 px-3 py-2 transition-colors',
                isActive
                  ? 'text-[hsl(var(--primary))]'
                  : 'text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]'
              )}
            >
              <div className="relative">
                <Icon className="h-5 w-5" />
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="absolute -right-2 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[hsl(var(--primary))] text-[10px] font-bold text-white">
                    {item.badge > 9 ? '9+' : item.badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-medium">{item.label}</span>
            </button>
          )
        })}
        <button
          onClick={() => setScreen('settings')}
          className={cn(
            'flex flex-col items-center gap-1 px-3 py-2 transition-colors',
            currentScreen === 'settings'
              ? 'text-[hsl(var(--primary))]'
              : 'text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]'
          )}
        >
          <Settings className="h-5 w-5" />
          <span className="text-[10px] font-medium">Settings</span>
        </button>
      </div>
    </nav>
  )
}
