<%@ page contentType="text/html;charset=UTF-8" pageEncoding="UTF-8" session="false" trimDirectiveWhitespaces="true" %>
<%@ taglib prefix="t" tagdir="/WEB-INF/tags" %>
<%@ taglib prefix="c" uri="jakarta.tags.core" %>
<%@ taglib prefix="fn" uri="jakarta.tags.functions" %>
<%-- The guest's meeting: js/visit.js asks the kit API for a join token and embeds the Meet Hour meeting (or shows the
     payment step while a paid booking is unpaid). Use cases that sell show the shop under the meeting. --%>
<t:layout>
    <div class="page"><div class="wrap">
        <div id="visit"><p class="muted">Getting your ${fn:escapeXml(noun)} ready…</p></div>
        <c:if test="${not empty shop}"><t:shop shop="${shop}" compact="true"/></c:if>
    </div></div>
</t:layout>
