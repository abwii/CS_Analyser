package veto

import (
	"log"
	"time"

	"github.com/gorilla/websocket"
)

const sendBufferSize = 16

// maxMessageSize is far above any valid ActionRequest: links are public, so a
// client must not be able to make the server buffer arbitrary payloads.
const maxMessageSize = 4096

// pongWait/pingPeriod are the standard gorilla/websocket keepalive values:
// without them, a client that drops without a clean TCP close (laptop
// sleep, a NAT timing out an idle connection, ...) leaves conn.ReadMessage
// blocked indefinitely in the handler's read loop, leaking that goroutine
// and its Client registration in the session until the OS eventually gives
// up - which can take a very long time. Pinging periodically and requiring
// a pong within pongWait bounds that.
const (
	pongWait   = 60 * time.Second
	pingPeriod = (pongWait * 9) / 10
)

type Client struct {
	conn *websocket.Conn
	send chan []byte
	done chan struct{}
	Team string
}

func newClient(conn *websocket.Conn, team string) *Client {
	conn.SetReadLimit(maxMessageSize)
	_ = conn.SetReadDeadline(time.Now().Add(pongWait))
	conn.SetPongHandler(func(string) error {
		return conn.SetReadDeadline(time.Now().Add(pongWait))
	})

	return &Client{
		conn: conn,
		send: make(chan []byte, sendBufferSize),
		done: make(chan struct{}),
		Team: team,
	}
}

func (c *Client) Send(payload []byte) {
	select {
	case c.send <- payload:
	default:
		c.Close()
	}
}

func (c *Client) Close() {
	select {
	case <-c.done:
	default:
		close(c.done)
	}
}

func (c *Client) writePump() {
	ticker := time.NewTicker(pingPeriod)
	defer ticker.Stop()

	for {
		select {
		case payload := <-c.send:
			if err := c.conn.WriteMessage(websocket.TextMessage, payload); err != nil {
				c.Close()
				return
			}
		case <-ticker.C:
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				c.Close()
				return
			}
		case <-c.done:
			if err := c.conn.Close(); err != nil {
				log.Printf("failed to close websocket connection: %v", err)
			}
			return
		}
	}
}
