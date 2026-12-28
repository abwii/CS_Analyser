package signature

import "slices"

const (
	// alike is the average distance under which rounds make a group. On 244
	// rounds of 11 real matches, 85% of the attacks of a group went to the same
	// site.
	alike = 0.55
	// MinGroup is how many times something is played before it is a habit.
	MinGroup = 3
)

// Group is a set of starts that look alike, by position.
type Group struct {
	Members []int
	// Typical is the one closest to all the others.
	Typical int
}

// Groups puts together the starts that look alike, the largest group first.
// Those that look like few others are left out.
func (a Atlas) Groups(starts []Signature) []Group {
	n := len(starts)
	distances := make([][]float64, n)
	for i := range distances {
		distances[i] = make([]float64, n)
	}
	for i := range n {
		for j := i + 1; j < n; j++ {
			distances[i][j] = a.Distance(starts[i], starts[j], MaxSeconds)
			distances[j][i] = distances[i][j]
		}
	}

	// Merge the two closest groups, by average distance, until none is close
	// enough.
	members := make([][]int, n)
	between := make([][]float64, n)
	for i := range n {
		members[i], between[i] = []int{i}, slices.Clone(distances[i])
	}
	for {
		from, to, best := -1, -1, alike
		for i := range n {
			for j := i + 1; j < n && members[i] != nil; j++ {
				if members[j] != nil && between[i][j] < best {
					from, to, best = i, j, between[i][j]
				}
			}
		}
		if from < 0 {
			break
		}
		one, other := float64(len(members[from])), float64(len(members[to]))
		for k := range n {
			between[from][k] = (one*between[from][k] + other*between[to][k]) / (one + other)
			between[k][from] = between[from][k]
		}
		members[from], members[to] = append(members[from], members[to]...), nil
	}

	groups := []Group{}
	for _, ofGroup := range members {
		if len(ofGroup) < MinGroup {
			continue
		}
		slices.Sort(ofGroup)
		total := func(i int) (sum float64) {
			for _, j := range ofGroup {
				sum += distances[i][j]
			}
			return sum
		}
		typical := ofGroup[0]
		for _, i := range ofGroup {
			if total(i) < total(typical) {
				typical = i
			}
		}
		groups = append(groups, Group{ofGroup, typical})
	}
	slices.SortStableFunc(groups, func(a, b Group) int { return len(b.Members) - len(a.Members) })
	return groups
}
