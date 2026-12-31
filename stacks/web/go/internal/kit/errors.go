package kit

import (
	"errors"
	"log"
	"net/http"
	"strings"

	"starterkit/internal/meethour"
	"starterkit/internal/stripe"
)

// KitError is a kit API answer that is not a success: an HTTP status and { error: "<code>", message: "<human text>" };
// some codes carry more fields (too_early: startsAt).
type KitError struct {
	Status  int
	Code    string
	Message string
	Extra   M
}

func (e *KitError) Error() string { return e.Message }

func kitError(status int, code, message string) *KitError {
	return &KitError{Status: status, Code: code, Message: message}
}

// errorAnswer turns an error into the kit API's status and JSON:
//   - KitError and Stripe errors as they are;
//   - Meet Hour errors: 503 demo_unavailable in demo mode (the pages then explain how to use your own account), 402
//     plan_required when the account's plan lacks the feature (Meet Hour code 1181), else 502 meethour;
//   - anything else: 500, logged.
func (k *Kit) errorAnswer(err error) (int, M) {
	var ke *KitError
	var se *stripe.Error
	var me *meethour.Error
	var tooBig *http.MaxBytesError
	switch {
	case errors.As(err, &ke):
		body := M{"error": ke.Code, "message": ke.Message}
		for key, v := range ke.Extra {
			body[key] = v
		}
		return ke.Status, body
	case errors.As(err, &se):
		return se.Status, M{"error": se.Code, "message": se.Message}
	case errors.As(err, &me):
		if k.demo() {
			return http.StatusServiceUnavailable, M{"error": "demo_unavailable", "message": me.Message, "code": me.Reason}
		}
		if me.PlanMissing() {
			plan := firstText(k.useCase()["plan"], "developer")
			return http.StatusPaymentRequired, M{"error": "plan_required", "plan": plan,
				"message": "This needs the Meet Hour " + strings.ToUpper(plan[:1]) + strings.ToLower(plan[1:]) + " plan."}
		}
		// One log line instead of a stack trace: these are answers from Meet Hour, not bugs in the kit.
		log.Printf("Meet Hour: %s (status %d, code %v)", me.Message, me.Status, me.Reason)
		return http.StatusBadGateway, M{"error": "meethour", "message": me.Message, "code": me.Reason}
	case errors.As(err, &tooBig):
		return http.StatusRequestEntityTooLarge, M{"error": "too_large", "message": "The request is too large."}
	}
	log.Printf("Kit error: %v", err)
	return http.StatusInternalServerError, M{"error": "server", "message": "Something went wrong. Please try again."}
}
