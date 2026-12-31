require "net/http"

# The HTTPS calls the kit makes (Meet Hour, the demo token service, Stripe, its own webhook receiver), with Ruby's own
# Net::HTTP. Tests set KitHttp.adapter to answer here instead, so nothing leaves the machine.
module KitHttp
  # Meet Hour, Stripe or the kit itself could not be reached (DNS, refused, timeout, TLS).
  class Unreachable < StandardError; end

  Response = Data.define(:status, :body)

  NETWORK_ERRORS = [ SocketError, SystemCallError, Timeout::Error, IOError, OpenSSL::SSL::SSLError,
                     Net::HTTPBadResponse, Net::ProtocolError ].freeze

  class << self
    # Tests: an object whose call(method, url, headers, body) gives [status, body] or raises Unreachable.
    attr_accessor :adapter

    def post_json(url, body, headers = {}, **timeouts)
      request(:post, url, { "Content-Type" => "application/json" }.merge(headers), JSON.generate(body), **timeouts)
    end

    def post_form(url, pairs, headers = {}, **timeouts)
      request(:post, url, { "Content-Type" => "application/x-www-form-urlencoded" }.merge(headers), URI.encode_www_form(pairs), **timeouts)
    end

    def request(method, url, headers = {}, body = nil, open_timeout: 8, read_timeout: 20)
      if adapter
        status, text = adapter.call(method.to_s.upcase, url, headers, body)
        return Response.new(status: status, body: text)
      end
      uri = URI(url)
      req = (method == :get ? Net::HTTP::Get : Net::HTTP::Post).new(uri)
      headers.each { |k, v| req[k] = v }
      req.body = body if body
      res = Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https", open_timeout: open_timeout,
                            read_timeout: read_timeout) { |http| http.request(req) }
      Response.new(status: res.code.to_i, body: res.body.to_s)
    rescue *NETWORK_ERRORS => e
      raise Unreachable, e.message
    end

    # The body as JSON, or nil when it is not JSON.
    def json(response)
      JSON.parse(response.body.to_s)
    rescue JSON::ParserError
      nil
    end
  end
end
