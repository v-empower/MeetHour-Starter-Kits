<%@ page contentType="text/html;charset=UTF-8" pageEncoding="UTF-8" session="false" trimDirectiveWhitespaces="true" %>
<%@ taglib prefix="t" tagdir="/WEB-INF/tags" %>
<%-- Waiting room: shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases
     with admit) or when it is time to join (the rest). js/waiting.js keeps it up to date. --%>
<t:layout>
    <div class="page"><div class="wrap">
        <div id="waiting"><p class="muted">Loading…</p></div>
    </div></div>
</t:layout>
