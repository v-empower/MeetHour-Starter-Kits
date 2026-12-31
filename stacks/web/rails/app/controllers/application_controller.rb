# Base of the kit's pages (server-rendered ERB, app/views). The kit API is app/controllers/api_controller.rb.
class ApplicationController < ActionController::Base
  helper KitHelper
end
