package io.meethour.starterkit.web;

import java.io.IOException;
import java.util.logging.Level;
import java.util.logging.Logger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import jakarta.servlet.DispatcherType;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import io.meethour.starterkit.App;

/**
 * The kit's pages, rendered by the JSP views in src/main/webapp/WEB-INF/jsp:
 *   /                            home            /host                         host dashboard
 *   /book                        booking         /host/session/{id}            the host in the meeting
 *   /visit/{id}/waiting          waiting room    /host/session/{id}/observe    Observe silently (quality review)
 *   /visit/{id}                  the meeting
 * Anything else is a file of the web root (css, js, theme photos) for Tomcat's default servlet, or the themed 404 page.
 */
public class PageServlet extends HttpServlet {

    private static final Logger LOG = Logger.getLogger(PageServlet.class.getName());
    private static final String ID = "([A-Za-z0-9_-]+)";
    private static final Pattern WAITING = Pattern.compile("^/visit/" + ID + "/waiting$");
    private static final Pattern VISIT = Pattern.compile("^/visit/" + ID + "$");
    private static final Pattern HOST_SESSION = Pattern.compile("^/host/session/" + ID + "$");
    private static final Pattern OBSERVE = Pattern.compile("^/host/session/" + ID + "/observe$");

    private final transient App app;
    private transient Pages pages;
    private transient Assets assets;

    public PageServlet(App app) {
        this.app = app;
    }

    @Override
    public void init() {
        pages = new Pages(app.kit, app.service);
        assets = new Assets(getServletContext());
    }

    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse res) throws ServletException, IOException {
        String path = req.getServletPath() + (req.getPathInfo() == null ? "" : req.getPathInfo());
        req.setAttribute("assets", assets);
        try {
            if (req.getDispatcherType() == DispatcherType.ERROR || path.equals("/404")) {
                notFound(req, res);
                return;
            }
            String view = route(req, path);
            if (view == null) {
                // A file of the web root, or 404 (the default servlet answers sendError(404): the themed page below).
                getServletContext().getNamedDispatcher("default").forward(req, res);
                return;
            }
            render(req, res, view);
        } catch (RuntimeException e) {
            LOG.log(Level.SEVERE, "Page failed: " + path, e);
            if (!res.isCommitted()) {
                res.reset();
                res.setStatus(500);
                req.setAttribute("assets", assets);
                render(req, res, pages.message(req, "Error", "Something went wrong", "Please try again in a moment."));
            }
        }
    }

    /** The view for a page path, or null when it is not a page. */
    private String route(HttpServletRequest req, String path) {
        switch (path) {
            case "/":
                return pages.home(req);
            case "/book":
                return pages.book(req);
            case "/host":
                return pages.host(req);
            default:
                break;
        }
        Matcher m;
        if ((m = WAITING.matcher(path)).matches()) {
            return pages.waiting(req, m.group(1));
        }
        if ((m = VISIT.matcher(path)).matches()) {
            return pages.visit(req, m.group(1));
        }
        if ((m = HOST_SESSION.matcher(path)).matches()) {
            return pages.hostSession(req, m.group(1));
        }
        if ((m = OBSERVE.matcher(path)).matches()) {
            return pages.observe(req, m.group(1));
        }
        return null;
    }

    private void notFound(HttpServletRequest req, HttpServletResponse res) throws ServletException, IOException {
        res.setStatus(404);
        render(req, res, pages.message(req, "Not found", "This page could not be found", "The link may be old or mistyped."));
    }

    private static void render(HttpServletRequest req, HttpServletResponse res, String view) throws ServletException, IOException {
        res.setContentType("text/html;charset=UTF-8");
        res.setHeader("Cache-Control", "no-store");
        req.getRequestDispatcher("/WEB-INF/jsp/" + view + ".jsp").forward(req, res);
    }
}
