<%@ page contentType="text/html;charset=UTF-8" pageEncoding="UTF-8" session="false" trimDirectiveWhitespaces="true" %>
<%@ taglib prefix="t" tagdir="/WEB-INF/tags" %>
<%@ taglib prefix="c" uri="jakarta.tags.core" %>
<%@ taglib prefix="fn" uri="jakarta.tags.functions" %>
<%-- Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support).
     js/book.js loads the times or sessions and sends the booking. --%>
<t:layout>
    <div class="page"><div class="wrap">
        <div class="page-head"><div><h1>${fn:escapeXml(heading)}</h1><p class="muted" style="margin: 8px 0 0">${fn:escapeXml(intro)}</p></div></div>
        <form id="book-form" class="${picker ? 'layout-2' : ''}" novalidate>
            <c:choose>
                <c:when test="${flow == 'one_to_one'}">
                    <section class="card" aria-labelledby="slots-title">
                        <h2 id="slots-title" style="font-size: 20px">${fn:escapeXml(slotsTitle)}</h2>
                        <div class="days" role="group" aria-label="Day" data-days></div>
                        <div data-slots><p class="muted">Loading…</p></div>
                        <p class="muted" style="margin-top: 12px; font-size: 14px">Times in ${fn:escapeXml(timezone)}.</p>
                    </section>
                </c:when>
                <c:when test="${flow == 'group' || flow == 'webinar'}">
                    <section class="card" aria-labelledby="sessions-title">
                        <h2 id="sessions-title" style="font-size: 20px">${fn:escapeXml(sessionsTitle)}</h2>
                        <div data-sessions><p class="muted">Loading…</p></div>
                    </section>
                </c:when>
            </c:choose>
            <section class="card" aria-label="Your details" data-details<c:if test="${not picker}"> style="max-width: 560px"</c:if>>
                <div class="field"><label for="name">${fn:escapeXml(nameLabel)}</label><input class="input" id="name" name="name" autocomplete="name" required maxlength="60"></div>
                <div class="field"><label for="email">${fn:escapeXml(emailLabel)}</label><input class="input" id="email" name="email" type="email" autocomplete="email"<c:if test="${flow != 'queue'}"> required</c:if>></div>
                <c:if test="${not empty notesLabel}">
                    <div class="field"><label for="notes">${fn:escapeXml(notesLabel)}</label><textarea class="input" id="notes" name="notes" maxlength="500"></textarea></div>
                </c:if>
                <button class="btn" type="submit" style="width: 100%">${fn:escapeXml(submitLabel)}</button>
            </section>
        </form>
    </div></div>
</t:layout>
