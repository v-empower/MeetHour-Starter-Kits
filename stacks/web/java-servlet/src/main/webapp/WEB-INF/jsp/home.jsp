<%@ page contentType="text/html;charset=UTF-8" pageEncoding="UTF-8" session="false" trimDirectiveWhitespaces="true" %>
<%@ taglib prefix="t" tagdir="/WEB-INF/tags" %>
<%@ taglib prefix="c" uri="jakarta.tags.core" %>
<%@ taglib prefix="fn" uri="jakarta.tags.functions" %>
<%-- Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the
     shop (use cases that sell or take gifts), the theme's two feature sections and "How it works". --%>
<t:layout>
    <section class="hero" style="background-image: url(${fn:escapeXml(photo)})">
        <div class="wrap">
            <c:if test="${demo}"><span class="demo-ribbon">● Demo mode: sample data and a 10-minute test meeting</span></c:if>
            <div class="kicker">${fn:escapeXml(texts.title)}</div>
            <h1>${fn:escapeXml(texts.text1)}</h1>
            <p>${fn:escapeXml(texts.text2)}</p>
            <div class="actions">
                <a class="btn" href="${cta}">${fn:escapeXml(ctaText)} →</a>
                <a class="btn secondary" href="#how">How it works</a>
            </div>
        </div>
    </section>

    <c:if test="${not empty shop}"><t:shop shop="${shop}" compact="false"/></c:if>

    <section class="section surface">
        <div class="wrap">
            <h2>${fn:escapeXml(texts.features_title)}</h2>
            <p class="lead">${fn:escapeXml(texts.features_text)}</p>
            <div class="grid3">
                <c:forEach items="${features}" var="item">
                    <article class="card">
                        <span class="ico">${item.icon}</span>
                        <h3>${fn:escapeXml(item.title)}</h3>
                        <p class="muted">${fn:escapeXml(item.text)}</p>
                    </article>
                </c:forEach>
            </div>
        </div>
    </section>

    <section class="section" id="how">
        <div class="wrap">
            <h2>How it works</h2>
            <p class="lead">${fn:escapeXml(useCaseSummary)}</p>
            <div class="grid3">
                <c:forEach items="${steps}" var="item">
                    <article class="card">
                        <span class="step-no">${item.no}</span>
                        <h3>${fn:escapeXml(item.title)}</h3>
                        <p class="muted">${fn:escapeXml(item.text)}</p>
                    </article>
                </c:forEach>
            </div>
        </div>
    </section>

    <section class="section band">
        <div class="wrap">
            <h2>${fn:escapeXml(texts.video_title)}</h2>
            <p class="lead">${fn:escapeXml(texts.video_text)}</p>
            <div class="grid3">
                <c:forEach items="${videoFeatures}" var="item">
                    <article class="card">
                        <span class="ico">${item.icon}</span>
                        <h3>${fn:escapeXml(item.title)}</h3>
                        <p>${fn:escapeXml(item.text)}</p>
                    </article>
                </c:forEach>
            </div>
            <div class="cta-row" style="margin-top: 32px">
                <p style="margin: 0">${fn:escapeXml(themeSummary)}</p>
                <a class="btn" href="${cta}">${fn:escapeXml(ctaText)}</a>
            </div>
        </div>
    </section>
</t:layout>
