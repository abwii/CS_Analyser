package veto

import (
	"encoding/json"
	"slices"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

const maxTeamNameLength = 40

type Session struct {
	mu        sync.Mutex
	state     State
	stepIndex int
	clients   map[*Client]struct{}
	createdAt time.Time
}

func newSession(format Format, order Order, teamA, teamB string, maps []string) (*Session, error) {
	if teamA == "" || teamB == "" {
		return nil, ErrEmptyTeamName
	}
	if utf8.RuneCountInString(teamA) > maxTeamNameLength || utf8.RuneCountInString(teamB) > maxTeamNameLength {
		return nil, ErrTeamNameTooLong
	}
	// Turns are tracked by team name, so two identical names would let either
	// side act for the other.
	if teamA == teamB {
		return nil, ErrSameTeamName
	}
	if format != FormatBO1 && format != FormatBO3 {
		return nil, ErrInvalidFormat
	}

	seen := make(map[string]struct{}, len(maps))
	for _, m := range maps {
		if _, ok := seen[m]; ok {
			return nil, ErrDuplicateMap
		}
		seen[m] = struct{}{}
	}

	steps, err := Steps(format, order, len(maps))
	if err != nil {
		return nil, err
	}

	moves := make([]Move, 0, len(steps))
	for _, step := range steps {
		team := teamB
		if step.First {
			team = teamA
		}
		moves = append(moves, Move{Team: team, Action: step.Action})
	}

	session := &Session{
		state: State{
			SessionID:     uuid.New(),
			Format:        format,
			TeamA:         teamA,
			TeamB:         teamB,
			Maps:          slices.Clone(maps),
			AvailableMaps: slices.Clone(maps),
			Moves:         moves,
			History:       []VetoEntry{},
		},
		clients:   make(map[*Client]struct{}),
		createdAt: time.Now(),
	}
	session.prepareNextStep()

	return session, nil
}

// prepareNextStep names who acts next, or closes the veto.
func (s *Session) prepareNextStep() {
	if s.stepIndex < len(s.state.Moves) {
		move := s.state.Moves[s.stepIndex]
		s.state.NextAction = move.Action
		s.state.CurrentTurn = move.Team
		return
	}
	if len(s.state.AvailableMaps) == 1 {
		s.state.DeciderMap = s.state.AvailableMaps[0]
	}
	s.state.Completed = true
	s.state.CurrentTurn = ""
	s.state.NextAction = ""
}

func (s *Session) ID() uuid.UUID {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.state.SessionID
}

func (s *Session) CreatedAt() time.Time {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.createdAt
}

func (s *Session) Snapshot() State {
	s.mu.Lock()
	defer s.mu.Unlock()
	return copyState(s.state)
}

// copyState copies what changes during a veto. Maps and Moves never do.
func copyState(state State) State {
	clone := state
	clone.AvailableMaps = append([]string{}, state.AvailableMaps...)
	clone.History = append([]VetoEntry{}, state.History...)
	return clone
}

func (s *Session) AddClient(c *Client) State {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.clients[c] = struct{}{}
	return copyState(s.state)
}

func (s *Session) RemoveClient(c *Client) {
	s.mu.Lock()
	delete(s.clients, c)
	s.mu.Unlock()
}

func (s *Session) ApplyAction(team string, action ActionType, mapName string) error {
	s.mu.Lock()

	if s.state.Completed {
		s.mu.Unlock()
		return ErrSessionCompleted
	}
	if team != s.state.TeamA && team != s.state.TeamB {
		s.mu.Unlock()
		return ErrUnknownTeam
	}
	if team != s.state.CurrentTurn {
		s.mu.Unlock()
		return ErrNotYourTurn
	}
	if s.state.Moves[s.stepIndex].Action != action {
		s.mu.Unlock()
		return ErrWrongActionType
	}

	mapIndex := -1
	for i, m := range s.state.AvailableMaps {
		if m == mapName {
			mapIndex = i
			break
		}
	}
	if mapIndex == -1 {
		s.mu.Unlock()
		return ErrMapNotAvailable
	}

	s.state.AvailableMaps = append(s.state.AvailableMaps[:mapIndex], s.state.AvailableMaps[mapIndex+1:]...)
	s.state.History = append(s.state.History, VetoEntry{Team: team, Map: mapName, Action: action})
	s.stepIndex++

	s.prepareNextStep()

	snapshot := copyState(s.state)
	clients := make([]*Client, 0, len(s.clients))
	for c := range s.clients {
		clients = append(clients, c)
	}
	s.mu.Unlock()

	broadcast(clients, snapshot)
	return nil
}

func broadcast(clients []*Client, state State) {
	payload, err := json.Marshal(state)
	if err != nil {
		return
	}
	for _, c := range clients {
		c.Send(payload)
	}
}
