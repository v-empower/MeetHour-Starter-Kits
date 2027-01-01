// The kit API's answer envelopes ({ booking }, { join }, { settings } ...).
package io.meethour.starterkit.api

import io.meethour.starterkit.kit.Booking
import io.meethour.starterkit.kit.ConferenceSettings
import io.meethour.starterkit.kit.Contact
import io.meethour.starterkit.kit.Join
import io.meethour.starterkit.kit.Order
import io.meethour.starterkit.kit.Product
import io.meethour.starterkit.kit.Recording
import io.meethour.starterkit.kit.Session
import io.meethour.starterkit.kit.WebhookEvent
import kotlinx.serialization.Serializable

@Serializable data class SessionsAnswer(val sessions: List<Session> = emptyList())
@Serializable data class BookAnswer(val booking: Booking, val session: Session, val guestToken: String)
@Serializable data class BookingAnswer(val booking: Booking)
@Serializable data class JoinAnswer(val join: Join)
/** POST /bookings/{id}/pay: checkoutUrl with Stripe, none for test payments (paid at once). */
@Serializable data class PayAnswer(val booking: Booking, val checkoutUrl: String? = null)
@Serializable data class ProductsAnswer(val products: List<Product> = emptyList())
/** POST /orders: orderToken reads the order back; checkoutUrl with Stripe, none for test payments. */
@Serializable data class OrderAnswer(val order: Order, val orderToken: String, val checkoutUrl: String? = null)
@Serializable data class OrderOnly(val order: Order)
@Serializable data class SessionAnswer(val session: Session)
@Serializable data class SettingsAnswer(val settings: ConferenceSettings)
@Serializable data class EventAnswer(val event: WebhookEvent)
@Serializable data class ContactsAnswer(val contacts: List<Contact> = emptyList())
@Serializable data class RecordingsAnswer(val recordings: List<Recording> = emptyList())
