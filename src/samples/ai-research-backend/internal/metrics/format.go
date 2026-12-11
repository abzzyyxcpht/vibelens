package metrics

type StatusPayload struct {
	State string
}

func FormatStatus(state string) StatusPayload {
	return StatusPayload{State: state}
}
