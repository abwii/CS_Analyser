package veto

import (
	"errors"

	"github.com/google/uuid"
)

type Format string

const (
	FormatBO1 Format = "BO1"
	FormatBO3 Format = "BO3"
)

// Order is who acts at each step of a best of one. Competitions differ; a best
// of three always alternates.
type Order string

const (
	// OrderAlternate gives one ban to each team in turn.
	OrderAlternate Order = "alternate"
	// OrderESL is one ban, two, two, then one.
	OrderESL Order = "esl"
	// OrderMajor is two bans, three, then one.
	OrderMajor Order = "major"
)

// blocks are the consecutive bans of each team, on seven maps.
var blocks = map[Order][]int{OrderESL: {1, 2, 2, 1}, OrderMajor: {2, 3, 1}}

const blockMapCount = 7

func (o Order) Valid() bool {
	return o == OrderAlternate || blocks[o] != nil
}

type ActionType string

const (
	ActionBan  ActionType = "ban"
	ActionPick ActionType = "pick"
)

var (
	ErrInvalidFormat    = errors.New("invalid format")
	ErrInvalidOrder     = errors.New("invalid order of bans")
	ErrOrderMapCount    = errors.New("this order of bans needs exactly 7 maps")
	ErrNotEnoughMaps    = errors.New("not enough maps for this format")
	ErrDuplicateMap     = errors.New("duplicate map in pool")
	ErrEmptyTeamName    = errors.New("team names must not be empty")
	ErrTeamNameTooLong  = errors.New("team names must be at most 40 characters")
	ErrSameTeamName     = errors.New("team names must be different")
	ErrSessionCompleted = errors.New("session already completed")
	ErrUnknownTeam      = errors.New("unknown team")
	ErrNotYourTurn      = errors.New("not this team's turn")
	ErrWrongActionType  = errors.New("action type does not match the expected step")
	ErrMapNotAvailable  = errors.New("map not available")
)

type VetoEntry struct {
	Team   string     `json:"team"`
	Map    string     `json:"map"`
	Action ActionType `json:"action"`
}

type State struct {
	SessionID uuid.UUID `json:"sessionId"`
	Format    Format    `json:"format"`
	TeamA     string    `json:"teamA"`
	TeamB     string    `json:"teamB"`
	// Maps is the whole pool, in an order that never changes.
	Maps          []string `json:"maps"`
	AvailableMaps []string `json:"availableMaps"`
	// Moves is every move of the veto, those already made included.
	Moves       []Move      `json:"moves"`
	CurrentTurn string      `json:"currentTurn"`
	NextAction  ActionType  `json:"nextAction,omitempty"`
	History     []VetoEntry `json:"history"`
	DeciderMap  string      `json:"deciderMap,omitempty"`
	Completed   bool        `json:"completed"`
}

// Move tells who does what at one point of a session.
type Move struct {
	Team   string     `json:"team"`
	Action ActionType `json:"action"`
}

// Step is one move of a veto.
type Step struct {
	Action ActionType
	// First tells that the move belongs to the team that starts the veto.
	First bool
}

// Steps lists every move of a veto, until one map is left.
func Steps(format Format, order Order, mapCount int) ([]Step, error) {
	sequence, err := buildSequence(format, mapCount)
	if err != nil {
		return nil, err
	}
	if !order.Valid() {
		return nil, ErrInvalidOrder
	}
	steps := make([]Step, 0, len(sequence))
	if format != FormatBO1 || order == OrderAlternate {
		for i, action := range sequence {
			steps = append(steps, Step{action, i%2 == 0})
		}
		return steps, nil
	}
	if mapCount != blockMapCount {
		return nil, ErrOrderMapCount
	}
	for i, bans := range blocks[order] {
		for range bans {
			steps = append(steps, Step{ActionBan, i%2 == 0})
		}
	}
	return steps, nil
}

func buildSequence(format Format, mapCount int) ([]ActionType, error) {
	if mapCount < 1 {
		return nil, ErrNotEnoughMaps
	}

	totalActions := mapCount - 1

	switch format {
	case FormatBO1:
		sequence := make([]ActionType, totalActions)
		for i := range sequence {
			sequence[i] = ActionBan
		}
		return sequence, nil
	case FormatBO3:
		picks := 2
		if totalActions < picks {
			return nil, ErrNotEnoughMaps
		}
		bansNeeded := totalActions - picks
		before := bansNeeded / 2
		after := bansNeeded - before

		sequence := make([]ActionType, 0, totalActions)
		for i := 0; i < before; i++ {
			sequence = append(sequence, ActionBan)
		}
		for i := 0; i < picks; i++ {
			sequence = append(sequence, ActionPick)
		}
		for i := 0; i < after; i++ {
			sequence = append(sequence, ActionBan)
		}
		return sequence, nil
	default:
		return nil, ErrInvalidFormat
	}
}
