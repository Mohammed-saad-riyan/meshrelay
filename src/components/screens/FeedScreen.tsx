import { useState, useEffect } from 'react'
import { useMessageStore } from '@/stores/messageStore'
import { useAppStore } from '@/stores/appStore'
import { bleMesh } from '@/services/bleMesh'
import { Button, Card, CardContent, Badge, Textarea } from '@/components/ui'
import { formatTimestamp, truncateId, generateColor } from '@/lib/utils'
import type { MessageType } from '@/types'
import {
  Send,
  Newspaper,
  AlertTriangle,
  RefreshCw,
  Trash2,
  Radio,
  Users,
  Zap
} from 'lucide-react'

// Only news and alert are shown in feed - DMs have their own screen
const MESSAGE_ICONS: Record<string, typeof Newspaper> = {
  news: Newspaper,
  alert: AlertTriangle
}

const MESSAGE_COLORS: Record<string, string> = {
  news: 'bg-blue-500/20 text-blue-400',
  alert: 'bg-red-500/20 text-red-400'
}

export function FeedScreen() {
  const [content, setContent] = useState('')
  const [messageType, setMessageType] = useState<MessageType>('news')
  const [isSending, setIsSending] = useState(false)
  const [lastBroadcastCount, setLastBroadcastCount] = useState<number | null>(null)

  const { messages, isLoading, loadMessages, createMessage, deleteMessage, clearExpired } = useMessageStore()
  const { sessionId } = useAppStore()

  const isNative = bleMesh.isNative()
  const meshStatus = isNative ? bleMesh.getStatus() : null

  useEffect(() => {
    loadMessages()

    // Clear expired messages periodically
    const interval = setInterval(() => {
      clearExpired()
    }, 5 * 60 * 1000) // Every 5 minutes

    return () => clearInterval(interval)
  }, [loadMessages, clearExpired])

  const handleSend = async () => {
    if (!content.trim()) return

    setIsSending(true)
    setLastBroadcastCount(null)
    try {
      await createMessage(messageType, content.trim())
      setContent('')
      // Show how many peers received the message
      if (isNative && bleMesh.isActive()) {
        const peerCount = bleMesh.getConnectedPeerCount()
        setLastBroadcastCount(peerCount)
        // Clear the broadcast count after 3 seconds
        setTimeout(() => setLastBroadcastCount(null), 3000)
      }
    } finally {
      setIsSending(false)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  return (
    <div className="flex flex-col gap-4 p-4 pb-24 max-w-2xl mx-auto">
      {/* Mesh Status Banner (only for native app) */}
      {isNative && meshStatus && (
        <Card className={`${meshStatus.isRunning ? 'border-green-500/30 bg-green-500/5' : 'border-amber-500/30 bg-amber-500/5'}`}>
          <CardContent className="p-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Radio className={`h-4 w-4 ${meshStatus.isRunning ? 'text-green-400 animate-pulse' : 'text-amber-400'}`} />
              <span className="text-xs font-medium">
                {meshStatus.isRunning ? 'Mesh Active' : 'Mesh Offline'}
              </span>
            </div>
            <div className="flex items-center gap-3 text-xs text-[hsl(var(--muted-foreground))]">
              <span className="flex items-center gap-1">
                <Users className="h-3.5 w-3.5" />
                {meshStatus.peerCount} peer{meshStatus.peerCount !== 1 ? 's' : ''}
              </span>
              {meshStatus.messagesRelayed > 0 && (
                <span className="flex items-center gap-1">
                  <Zap className="h-3.5 w-3.5" />
                  {meshStatus.messagesRelayed} relayed
                </span>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Broadcast Feedback */}
      {lastBroadcastCount !== null && (
        <Card className="border-green-500/50 bg-green-500/10">
          <CardContent className="p-2 flex items-center justify-center gap-2 text-green-400">
            <Zap className="h-4 w-4" />
            <span className="text-xs font-medium">
              Broadcast sent to {lastBroadcastCount} peer{lastBroadcastCount !== 1 ? 's' : ''}!
            </span>
          </CardContent>
        </Card>
      )}

      {/* Compose */}
      <Card>
        <CardContent className="p-3 sm:p-4">
          <div className="flex flex-wrap gap-2 mb-3">
            {(['news', 'alert'] as const).map((type) => {
              const Icon = MESSAGE_ICONS[type]
              return (
                <button
                  key={type}
                  onClick={() => setMessageType(type)}
                  className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                    messageType === type
                      ? MESSAGE_COLORS[type]
                      : 'bg-[hsl(var(--secondary))] text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden xs:inline sm:inline">{type.charAt(0).toUpperCase() + type.slice(1)}</span>
                  <span className="xs:hidden sm:hidden">{type.charAt(0).toUpperCase()}</span>
                </button>
              )
            })}
          </div>

          <div className="flex gap-2">
            <Textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={`Share ${messageType === 'alert' ? 'an urgent alert' : 'local news'}...`}
              rows={2}
              className="flex-1 text-sm sm:text-base"
            />
            <Button
              onClick={handleSend}
              disabled={!content.trim() || isSending}
              size="icon"
              className="self-end flex-shrink-0"
            >
              {isSending ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Actions */}
      <div className="flex gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => loadMessages()}
          disabled={isLoading}
          className="text-xs sm:text-sm"
        >
          <RefreshCw className={`h-4 w-4 mr-1.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => clearExpired()}
          className="text-xs sm:text-sm"
        >
          <Trash2 className="h-4 w-4 mr-1.5" />
          <span className="hidden sm:inline">Clear Expired</span>
        </Button>
        <span className="ml-auto text-xs text-[hsl(var(--muted-foreground))] self-center">
          {messages.filter(m => m.type === 'news' || m.type === 'alert').length} message{messages.filter(m => m.type === 'news' || m.type === 'alert').length !== 1 ? 's' : ''}
        </span>
      </div>

      {/* Messages - only show news and alert, not DMs */}
      {(() => {
        const feedMessages = messages.filter(m => m.type === 'news' || m.type === 'alert')
        return (
      <div className="space-y-3">
        {feedMessages.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-[hsl(var(--muted-foreground))]">
              <Newspaper className="h-10 w-10 sm:h-12 sm:w-12 mx-auto mb-3 opacity-50" />
              <p className="text-sm sm:text-base">No messages yet</p>
              <p className="text-xs sm:text-sm mt-1">
                Create a message above or scan a QR code to get started
              </p>
            </CardContent>
          </Card>
        ) : (
          feedMessages.map((message) => {
            const Icon = MESSAGE_ICONS[message.type] || Newspaper
            const isOwn = message.senderId === sessionId

            return (
              <Card key={message.id} className="overflow-hidden">
                <CardContent className="p-3 sm:p-4">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                      <div
                        className="h-7 w-7 sm:h-8 sm:w-8 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0"
                        style={{ backgroundColor: generateColor(message.senderId) }}
                      >
                        {truncateId(message.senderId, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                          <span className="text-xs sm:text-sm font-medium truncate">
                            {isOwn ? 'You' : truncateId(message.senderId)}
                          </span>
                          <Badge className={`${MESSAGE_COLORS[message.type]} text-[10px] sm:text-xs px-1.5 sm:px-2`}>
                            <Icon className="h-2.5 w-2.5 sm:h-3 sm:w-3 mr-0.5 sm:mr-1" />
                            <span className="hidden sm:inline">{message.type}</span>
                          </Badge>
                        </div>
                        <p className="text-[10px] sm:text-xs text-[hsl(var(--muted-foreground))] flex items-center gap-1">
                          <span>{formatTimestamp(message.timestamp)}</span>
                          {message.hopCount > 0 && (
                            <span className="flex items-center gap-0.5 ml-1 px-1.5 py-0.5 rounded bg-[hsl(var(--secondary))]">
                              <Radio className="h-3 w-3" />
                              {message.hopCount}/{message.maxHops}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    {isOwn && (
                      <button
                        onClick={() => deleteMessage(message.id)}
                        className="text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--destructive))] transition-colors p-1 flex-shrink-0"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <p className="text-xs sm:text-sm whitespace-pre-wrap break-words">
                    {message.content}
                  </p>
                </CardContent>
              </Card>
            )
          })
        )}
      </div>
        )
      })()}
    </div>
  )
}
