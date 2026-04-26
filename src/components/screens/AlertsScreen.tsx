import { useMemo } from 'react'
import { useMessageStore } from '@/stores/messageStore'
import { Card, CardContent, Badge } from '@/components/ui'
import { formatTimestamp, truncateId, generateColor } from '@/lib/utils'
import { AlertTriangle, Bell, Volume2 } from 'lucide-react'

export function AlertsScreen() {
  const { messages } = useMessageStore()

  // Filter for alerts only (government-style emergency alerts)
  const alertMessages = useMemo(() => {
    return messages.filter((m) => m.type === 'alert')
  }, [messages])

  return (
    <div className="flex flex-col gap-4 p-4 pb-24 max-w-2xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-2 mb-2">
        <Bell className="h-5 w-5 text-red-500" />
        <h2 className="text-base sm:text-lg font-semibold">Emergency Alerts</h2>
        {alertMessages.length > 0 && (
          <Badge variant="destructive" className="ml-auto text-xs">
            {alertMessages.length}
          </Badge>
        )}
      </div>

      {/* Info banner */}
      <Card className="border-amber-500/50 bg-amber-500/10">
        <CardContent className="p-3 flex items-center gap-2">
          <Volume2 className="h-4 w-4 text-amber-500 flex-shrink-0" />
          <p className="text-xs text-amber-200">
            Alerts trigger sound and notification even when app is minimized
          </p>
        </CardContent>
      </Card>

      {alertMessages.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-[hsl(var(--muted-foreground))]">
            <AlertTriangle className="h-10 w-10 sm:h-12 sm:w-12 mx-auto mb-3 opacity-50" />
            <p className="text-sm sm:text-base">No emergency alerts</p>
            <p className="text-xs sm:text-sm mt-1">
              Government-style emergency alerts will appear here with sound notifications
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {alertMessages.map((message) => (
            <Card
              key={message.id}
              className="border-l-4 border-l-red-500 bg-red-500/5"
            >
              <CardContent className="p-3 sm:p-4">
                <div className="flex items-start gap-2 sm:gap-3">
                  <div className="p-1.5 sm:p-2 rounded-full flex-shrink-0 bg-red-500/20">
                    <AlertTriangle className="h-4 w-4 sm:h-5 sm:w-5 text-red-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mb-1">
                      <Badge variant="destructive" className="uppercase text-[9px] sm:text-[10px] px-1.5">
                        EMERGENCY ALERT
                      </Badge>
                      <span className="text-[10px] sm:text-xs text-[hsl(var(--muted-foreground))]">
                        {formatTimestamp(message.timestamp)}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm whitespace-pre-wrap break-words font-medium">
                      {message.content}
                    </p>
                    <div className="flex items-center gap-1.5 sm:gap-2 mt-2 text-[10px] sm:text-xs text-[hsl(var(--muted-foreground))]">
                      <div
                        className="h-3.5 w-3.5 sm:h-4 sm:w-4 rounded-full flex items-center justify-center text-[7px] sm:text-[8px] font-bold text-white flex-shrink-0"
                        style={{ backgroundColor: generateColor(message.senderId) }}
                      >
                        {truncateId(message.senderId, 1).toUpperCase()}
                      </div>
                      <span className="truncate">{truncateId(message.senderId)}</span>
                      {message.hopCount > 0 && (
                        <span className="flex-shrink-0">• {message.hopCount} hop{message.hopCount > 1 ? 's' : ''}</span>
                      )}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
