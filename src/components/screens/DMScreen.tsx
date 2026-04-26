import { useState, useEffect, useRef } from 'react'
import { useMessageStore } from '@/stores/messageStore'
import { useAppStore } from '@/stores/appStore'
import { Button, Card, CardContent, CardHeader, CardTitle, Badge } from '@/components/ui'
import * as storage from '@/services/storage'
import type { MeshMessage, MeshPeer } from '@/types'
import { MessageSquare, Users, Send, ArrowLeft, Lock, Clock, User } from 'lucide-react'

type Mode = 'list' | 'contacts' | 'chat'

export function DMScreen() {
  const [mode, setMode] = useState<Mode>('list')
  const [selectedPeer, setSelectedPeer] = useState<MeshPeer | null>(null)
  const [conversation, setConversation] = useState<MeshMessage[]>([])
  const [newMessage, setNewMessage] = useState('')
  const [isSending, setIsSending] = useState(false)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const { peers, loadPeers, createMessage, messages } = useMessageStore()
  const { sessionId } = useAppStore()

  // Load peers on mount
  useEffect(() => {
    loadPeers()
  }, [loadPeers])

  // Load conversation when peer is selected
  useEffect(() => {
    if (selectedPeer) {
      loadConversation(selectedPeer.id)
    }
  }, [selectedPeer, messages])

  // Scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [conversation])

  const loadConversation = async (peerId: string) => {
    const msgs = await storage.getConversation(sessionId, peerId)
    setConversation(msgs)
  }

  const openChat = (peer: MeshPeer) => {
    setSelectedPeer(peer)
    setMode('chat')
  }

  const sendDM = async () => {
    if (!newMessage.trim() || !selectedPeer || isSending) return

    setIsSending(true)
    try {
      await createMessage('dm', newMessage.trim(), selectedPeer.id)
      setNewMessage('')
      await loadConversation(selectedPeer.id)
    } catch (error) {
      console.error('Failed to send DM:', error)
    } finally {
      setIsSending(false)
    }
  }

  const formatTime = (timestamp: number) => {
    const date = new Date(timestamp)
    const now = new Date()
    const diffMs = now.getTime() - date.getTime()
    const diffMins = Math.floor(diffMs / 60000)
    const diffHours = Math.floor(diffMs / 3600000)

    if (diffMins < 1) return 'Just now'
    if (diffMins < 60) return `${diffMins}m ago`
    if (diffHours < 24) return `${diffHours}h ago`
    return date.toLocaleDateString()
  }

  // Get conversations list (peers with messages)
  const getConversations = () => {
    const dmMessages = messages.filter(m =>
      m.type === 'dm' && (m.senderId === sessionId || m.recipientId === sessionId)
    )

    // Group by peer
    const convMap = new Map<string, { peer: MeshPeer | null, lastMessage: MeshMessage }>()

    for (const msg of dmMessages) {
      const peerId = msg.senderId === sessionId ? msg.recipientId : msg.senderId
      if (!peerId) continue

      const existing = convMap.get(peerId)
      if (!existing || msg.timestamp > existing.lastMessage.timestamp) {
        const peer = peers.find(p => p.id === peerId) || null
        convMap.set(peerId, { peer, lastMessage: msg })
      }
    }

    return Array.from(convMap.entries())
      .sort((a, b) => b[1].lastMessage.timestamp - a[1].lastMessage.timestamp)
  }

  // Chat view
  if (mode === 'chat' && selectedPeer) {
    return (
      <div className="flex flex-col h-full pb-20">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-[hsl(var(--background))] border-b border-[hsl(var(--border))] p-3">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => setMode('list')}>
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <span className="font-medium">
                  {selectedPeer.displayName || `User ${selectedPeer.id.slice(0, 8)}`}
                </span>
                <Badge variant="secondary" className="text-[10px]">
                  <Lock className="h-2 w-2 mr-1" />
                  E2E
                </Badge>
              </div>
              <code className="text-xs text-[hsl(var(--muted-foreground))]">
                {selectedPeer.id.slice(0, 12)}...
              </code>
            </div>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {conversation.length === 0 ? (
            <div className="text-center py-8 text-[hsl(var(--muted-foreground))]">
              <Lock className="h-8 w-8 mx-auto mb-2 opacity-50" />
              <p className="text-sm">End-to-end encrypted</p>
              <p className="text-xs mt-1">Messages are encrypted and relayed through the mesh</p>
            </div>
          ) : (
            conversation.map((msg) => {
              const isMine = msg.senderId === sessionId
              return (
                <div
                  key={msg.id}
                  className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[80%] p-3 rounded-lg ${
                      isMine
                        ? 'bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))]'
                        : 'bg-[hsl(var(--muted))]'
                    }`}
                  >
                    <p className="text-sm break-words">{msg.content}</p>
                    <div className={`flex items-center gap-1 mt-1 text-[10px] ${
                      isMine ? 'opacity-70' : 'text-[hsl(var(--muted-foreground))]'
                    }`}>
                      <Clock className="h-2 w-2" />
                      {formatTime(msg.timestamp)}
                      {msg.hopCount > 0 && (
                        <span className="ml-1">• {msg.hopCount} hops</span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        <div className="sticky bottom-16 bg-[hsl(var(--background))] border-t border-[hsl(var(--border))] p-3">
          <div className="flex gap-2">
            <input
              type="text"
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && sendDM()}
              placeholder="Type a message..."
              className="flex-1 px-3 py-2 rounded-lg bg-[hsl(var(--input))] border border-[hsl(var(--border))] text-sm focus:outline-none focus:ring-2 focus:ring-[hsl(var(--primary))]"
            />
            <Button
              onClick={sendDM}
              disabled={!newMessage.trim() || isSending}
              variant="primary"
              size="icon"
            >
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    )
  }

  // Contacts view
  if (mode === 'contacts') {
    return (
      <div className="flex flex-col gap-4 p-4 pb-24 max-w-lg mx-auto">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="h-5 w-5" />
              Mesh Directory
            </CardTitle>
            <Button variant="ghost" size="sm" onClick={() => setMode('list')}>
              <ArrowLeft className="h-4 w-4 mr-1" />
              Back
            </Button>
          </CardHeader>
          <CardContent>
            {peers.length === 0 ? (
              <div className="text-center py-8 text-[hsl(var(--muted-foreground))]">
                <Users className="h-12 w-12 mx-auto mb-3 opacity-30" />
                <p className="text-sm font-medium">No peers discovered yet</p>
                <p className="text-xs mt-1">
                  Peers appear when they share messages on the mesh
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {peers.map((peer) => (
                  <button
                    key={peer.id}
                    onClick={() => openChat(peer)}
                    className="w-full p-3 rounded-lg bg-[hsl(var(--muted))] hover:bg-[hsl(var(--accent))] transition-colors text-left"
                  >
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-full bg-[hsl(var(--primary))] flex items-center justify-center text-[hsl(var(--primary-foreground))]">
                        <User className="h-5 w-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-medium truncate">
                          {peer.displayName || `User ${peer.id.slice(0, 8)}`}
                        </div>
                        <code className="text-xs text-[hsl(var(--muted-foreground))]">
                          {peer.id.slice(0, 16)}...
                        </code>
                      </div>
                      <div className="text-right text-xs text-[hsl(var(--muted-foreground))]">
                        <div>{formatTime(peer.lastSeen)}</div>
                        <div>{peer.messageCount} msgs</div>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    )
  }

  // Conversations list view
  const conversations = getConversations()

  return (
    <div className="flex flex-col gap-4 p-4 pb-24 max-w-lg mx-auto">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessageSquare className="h-5 w-5" />
            Direct Messages
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-[hsl(var(--muted-foreground))]">
            Send encrypted messages through the mesh. Only the recipient can read them.
          </p>

          {/* View contacts button */}
          <Button
            onClick={() => setMode('contacts')}
            variant="outline"
            className="w-full"
          >
            <Users className="h-4 w-4 mr-2" />
            View Mesh Directory ({peers.length} peers)
          </Button>

          {/* Conversations */}
          {conversations.length === 0 ? (
            <div className="text-center py-6 text-[hsl(var(--muted-foreground))]">
              <MessageSquare className="h-10 w-10 mx-auto mb-2 opacity-30" />
              <p className="text-sm">No conversations yet</p>
              <p className="text-xs mt-1">Select a peer from the directory to start</p>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-[hsl(var(--muted-foreground))] font-medium">
                Recent Conversations
              </p>
              {conversations.map(([peerId, { peer, lastMessage }]) => (
                <button
                  key={peerId}
                  onClick={() => {
                    if (peer) openChat(peer)
                  }}
                  className="w-full p-3 rounded-lg bg-[hsl(var(--muted))] hover:bg-[hsl(var(--accent))] transition-colors text-left"
                >
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-full bg-[hsl(var(--primary))] flex items-center justify-center text-[hsl(var(--primary-foreground))]">
                      <User className="h-5 w-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate">
                        {peer?.displayName || `User ${peerId?.slice(0, 8)}`}
                      </div>
                      <div className="text-xs text-[hsl(var(--muted-foreground))] truncate flex items-center gap-1">
                        <Lock className="h-2 w-2" />
                        {lastMessage.content.slice(0, 40)}...
                      </div>
                    </div>
                    <div className="text-xs text-[hsl(var(--muted-foreground))]">
                      {formatTime(lastMessage.timestamp)}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Info */}
          <div className="bg-[hsl(var(--muted))] rounded-lg p-3 text-xs text-[hsl(var(--muted-foreground))]">
            <div className="flex items-start gap-2">
              <Lock className="h-4 w-4 mt-0.5 flex-shrink-0" />
              <div>
                <p className="font-medium">End-to-End Encrypted</p>
                <p className="mt-1">
                  Messages are encrypted with the recipient's public key. Other mesh nodes relay
                  the message but cannot read it.
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
