'use client'

import { useState, useEffect, useRef } from 'react'
import { createClient } from '@/utils/supabase/client'
import styles from './Dashboard.module.css'

type Conversation = {
  id: string
  phone_number: string
  created_at: string
  updated_at: string
}

type Message = {
  id: string
  conversation_id: string
  role: 'user' | 'assistant'
  content: string
  created_at: string
}

export default function DashboardClient({
  initialConversations,
}: {
  initialConversations: Conversation[]
}) {
  const [conversations, setConversations] = useState<Conversation[]>(
    initialConversations
  )
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [loadingMessages, setLoadingMessages] = useState(false)
  
  const supabase = createClient()
  const messagesEndRef = useRef<HTMLDivElement>(null)

  // Scroll to bottom when messages update
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // Fetch messages when a conversation is selected
  useEffect(() => {
    if (!selectedConv) return

    const fetchMessages = async () => {
      setLoadingMessages(true)
      const { data } = await supabase
        .from('messages')
        .select('*')
        .eq('conversation_id', selectedConv.id)
        .order('created_at', { ascending: true })
      
      if (data) setMessages(data)
      setLoadingMessages(false)
    }

    fetchMessages()
  }, [selectedConv, supabase])

  // Realtime Subscriptions
  useEffect(() => {
    // Listen for new or updated conversations
    const convSubscription = supabase
      .channel('conversations_channel')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'conversations' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setConversations((prev) => [payload.new as Conversation, ...prev])
          } else if (payload.eventType === 'UPDATE') {
            setConversations((prev) =>
              prev.map((c) =>
                c.id === (payload.new as Conversation).id
                  ? (payload.new as Conversation)
                  : c
              ).sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
            )
          }
        }
      )
      .subscribe()

    // Listen for new messages
    const msgSubscription = supabase
      .channel('messages_channel')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload) => {
          const newMessage = payload.new as Message
          if (selectedConv && newMessage.conversation_id === selectedConv.id) {
            setMessages((prev) => [...prev, newMessage])
          }
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(convSubscription)
      supabase.removeChannel(msgSubscription)
    }
  }, [supabase, selectedConv])

  const formatTime = (isoString: string) => {
    const date = new Date(isoString)
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }

  return (
    <div className={styles.dashboard}>
      {/* Sidebar: Conversations */}
      <div className={styles.sidebar}>
        <div className={styles.sidebarHeader}>
          <h2>Conversations</h2>
        </div>
        <div className={styles.convList}>
          {conversations.map((conv) => (
            <div
              key={conv.id}
              className={`${styles.convItem} ${
                selectedConv?.id === conv.id ? styles.convItemActive : ''
              }`}
              onClick={() => setSelectedConv(conv)}
            >
              <div className={styles.convPhone}>{conv.phone_number}</div>
              <div className={styles.convTime}>
                {formatTime(conv.updated_at)}
              </div>
            </div>
          ))}
          {conversations.length === 0 && (
            <div className={styles.emptyText}>No conversations yet</div>
          )}
        </div>
      </div>

      {/* Main Chat Area */}
      <div className={styles.chatArea}>
        {selectedConv ? (
          <>
            <div className={styles.chatHeader}>
              <h2>{selectedConv.phone_number}</h2>
              <span className={styles.statusBadge}>Live</span>
            </div>
            
            <div className={styles.messageList}>
              {loadingMessages ? (
                <div className={styles.loadingWrapper}>
                  <div className={styles.spinner}></div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`${styles.messageWrapper} ${
                      msg.role === 'user'
                        ? styles.messageUser
                        : styles.messageAssistant
                    }`}
                  >
                    <div className={styles.messageBubble}>
                      {msg.content}
                      <div className={styles.messageTime}>
                        {formatTime(msg.created_at)}
                      </div>
                    </div>
                  </div>
                ))
              )}
              {messages.length === 0 && !loadingMessages && (
                <div className={styles.emptyText}>
                  Waiting for messages...
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
            
            <div className={styles.chatFooter}>
              <p>Bot handles all replies automatically.</p>
            </div>
          </>
        ) : (
          <div className={styles.welcomeState}>
            <div className={styles.welcomeIcon}>💬</div>
            <h2>QuickShip Dashboard</h2>
            <p>Select a conversation from the sidebar to view the transcript.</p>
          </div>
        )}
      </div>
    </div>
  )
}
