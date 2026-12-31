<%@ page contentType="text/html;charset=UTF-8" pageEncoding="UTF-8" session="false" trimDirectiveWhitespaces="true" %>
<%@ taglib prefix="t" tagdir="/WEB-INF/tags" %>
<%@ taglib prefix="fn" uri="jakarta.tags.functions" %>
<%-- A message page: unknown pages (404) and errors. --%>
<t:layout>
    <div class="page"><div class="wrap">
        <div class="card" style="max-width: 560px">
            <h1 style="font-size: 28px">${fn:escapeXml(heading)}</h1>
            <p class="muted">${fn:escapeXml(text)}</p>
            <a class="btn" href="/">Back to home</a>
        </div>
    </div></div>
</t:layout>
