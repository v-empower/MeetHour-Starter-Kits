<%@ tag pageEncoding="UTF-8" trimDirectiveWhitespaces="true" description="The page frame" %>
<%@ taglib prefix="c" uri="jakarta.tags.core" %>
<%@ taglib prefix="fn" uri="jakarta.tags.functions" %>
<%-- Page frame: theme colours (light and dark), header with the brand and links, footer with credits (no "Video
     meetings by Meet Hour" line for white-label kits). The page's attributes come from web/Pages.java. --%>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${fn:escapeXml(pageTitle)}</title>
    <meta name="description" content="${fn:escapeXml(description)}">
    <%-- Light by default, dark with the system setting, and the switch's choice (data-scheme) over both. --%>
    <style>${themeCss}</style>
    <script>try{var s=localStorage.getItem('kit-scheme');if(s)document.documentElement.dataset.scheme=s}catch(e){}</script>
    <link rel="stylesheet" href="${assets.url('css/kit.css')}">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="header">
    <div class="wrap">
        <a href="/" class="brand" aria-label="${fn:escapeXml(appName)}, home">
            <span class="brand-mark"><c:choose><c:when test="${not empty logo}"><img src="${fn:escapeXml(logo)}" alt=""></c:when><c:otherwise>${brandIcon}</c:otherwise></c:choose></span>
            <span class="brand-name">${fn:escapeXml(appName)}</span>
        </a>
        <nav class="nav" aria-label="Main">
            <a href="/#how" class="hide-sm">How it works</a>
            <c:if test="${bookLink}"><a href="/book">${fn:escapeXml(bookLabel)}</a></c:if>
            <a href="/host">${fn:escapeXml(hostLabel)}</a>
            <button type="button" class="icon-btn" data-theme-toggle aria-label="Use dark mode" title="Use dark mode"><span aria-hidden="true">☾</span></button>
        </nav>
    </div>
</header>
<main id="main"><jsp:doBody/></main>
<footer class="footer">
    <div class="wrap">
        <span>${fn:escapeXml(copyright)}</span>
        <c:choose>
            <c:when test="${whiteLabel}"><span>Photo: Unsplash</span></c:when>
            <c:otherwise><span>Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a> · Photo: Unsplash</span></c:otherwise>
        </c:choose>
    </div>
</footer>
<c:if test="${not empty pageJson}"><script type="application/json" id="kit-data">${pageJson}</script></c:if>
<script src="${assets.url('js/kit.js')}"></script>
<c:forEach items="${scripts}" var="script"><script src="${assets.url(script)}"></script></c:forEach>
</body>
</html>
