<%@ page contentType="text/html;charset=UTF-8" pageEncoding="UTF-8" session="false" trimDirectiveWhitespaces="true" %>
<%@ taglib prefix="t" tagdir="/WEB-INF/tags" %>
<%-- The host's side of a session: joins as moderator (admits from the lobby, ends the meeting for everyone), or, at
     /host/session/{id}/observe, watches silently with the read-only ghost toolbar (quality review). js/visit.js. --%>
<t:layout>
    <div class="page"><div class="wrap">
        <div id="visit"><p class="muted">Starting…</p></div>
    </div></div>
</t:layout>
