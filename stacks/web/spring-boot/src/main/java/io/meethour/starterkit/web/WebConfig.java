package io.meethour.starterkit.web;

import java.io.IOException;
import java.nio.file.Path;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import io.meethour.starterkit.kit.KitError;
import io.meethour.starterkit.kit.KitService;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.util.WebUtils;

/**
 * The theme photos (public/themes, written next to the app by the kit generator) at /themes/*, host sign-in for
 * /api/kit/host/*, and "never cache" for every API answer.
 */
@Configuration
public class WebConfig implements WebMvcConfigurer {

    private final KitService kit;

    public WebConfig(KitService kit) {
        this.kit = kit;
    }

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        String themes = Path.of("public", "themes").toAbsolutePath().toUri().toString();
        registry.addResourceHandler("/themes/**").addResourceLocations(themes.endsWith("/") ? themes : themes + "/");
    }

    /** Host endpoints: the kit_host cookie (web, set by POST /api/kit/host/login) or X-Host-Code (mobile). */
    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override
            public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
                var cookie = WebUtils.getCookie(request, "kit_host");
                if (!kit.hostAllowed(request.getHeader("X-Host-Code"), cookie == null ? null : cookie.getValue())) {
                    throw new KitError("host_auth", "Sign in with the host code.", 401);
                }
                return true;
            }
        }).addPathPatterns("/api/kit/host/**").excludePathPatterns("/api/kit/host/login", "/api/kit/host/logout");
    }

    @Bean
    public OncePerRequestFilter apiNoStore() {
        return new OncePerRequestFilter() {
            @Override
            protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws ServletException, IOException {
                if (request.getRequestURI().startsWith("/api/")) {
                    response.setHeader("Cache-Control", "no-store");
                }
                chain.doFilter(request, response);
            }
        };
    }
}
