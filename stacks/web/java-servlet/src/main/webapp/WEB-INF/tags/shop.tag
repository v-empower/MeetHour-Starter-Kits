<%@ tag pageEncoding="UTF-8" trimDirectiveWhitespaces="true" description="The shop panel" %>
<%@ attribute name="shop" required="true" type="java.util.Map" %>
<%@ attribute name="compact" type="java.lang.Boolean" %>
<%@ taglib prefix="c" uri="jakarta.tags.core" %>
<%@ taglib prefix="fn" uri="jakarta.tags.functions" %>
<%-- Shop panel (payment mode "products": live shopping, fundraising): the buyer's name and e-mail, the products as
     cards (an icon tile, or the product's own picture when kit.config.json gives one), Buy, and this device's orders
     with their status. js/shop.js sends the orders. Test payments say so; Stripe opens its payment page. --%>
<section class="${compact ? 'shop-panel card' : 'section shop-section'}" id="shop" aria-labelledby="shop-title" data-shop>
    <div class="${compact ? '' : 'wrap'}">
        <div class="shop-head">
            <h2 id="shop-title">${fn:escapeXml(shop.title)}</h2>
            <c:if test="${not empty shop.test}"><p class="pay-note">${shop.infoIcon}<span>${fn:escapeXml(shop.test)}</span></p></c:if>
        </div>
        <div class="shop">
            <form class="card shop-buyer" data-shop-buyer novalidate aria-label="Your details">
                <div class="field"><label for="shop-name">Your name</label><input class="input" id="shop-name" name="name" autocomplete="name" maxlength="60" required></div>
                <div class="field"><label for="shop-email">E-mail</label><input class="input" id="shop-email" name="email" type="email" autocomplete="email" required></div>
                <div data-shop-status aria-live="polite"></div>
            </form>
            <div class="products">
                <c:forEach items="${shop.products}" var="p">
                    <article class="card product" data-product="${fn:escapeXml(p.id)}">
                        <div class="product-top">
                            <span class="product-tile"><c:choose><c:when test="${not empty p.imageUrl}"><img src="${fn:escapeXml(p.imageUrl)}" alt=""></c:when><c:otherwise>${shop.giftIcon}</c:otherwise></c:choose></span>
                            <div class="product-body">
                                <h3>${fn:escapeXml(p.name)}</h3>
                                <c:if test="${not empty p.description}"><p class="muted">${fn:escapeXml(p.description)}</p></c:if>
                            </div>
                        </div>
                        <div class="product-buy">
                            <strong class="price">${fn:escapeXml(p.priceText)}</strong>
                            <select class="input qty" id="qty-${fn:escapeXml(p.id)}" data-qty title="${fn:escapeXml(shop.quantity)}" aria-label="${fn:escapeXml(shop.quantity)}: ${fn:escapeXml(p.name)}">
                                <c:forEach items="${shop.quantities}" var="q"><option value="${q}">${q}</option></c:forEach>
                            </select>
                            <button class="btn" type="button" data-buy="${fn:escapeXml(p.id)}">${fn:escapeXml(shop.buy)}</button>
                        </div>
                    </article>
                </c:forEach>
            </div>
        </div>
    </div>
</section>
<script type="application/json" id="kit-shop">${shop.json}</script>
