class ApplicationRecord < ActiveRecord::Base
  primary_abstract_class

  # Ids are opaque strings with a type prefix ("s_8f2k1aQz"), like every kit backend's.
  def self.new_id(prefix)
    "#{prefix}_#{SecureRandom.urlsafe_base64(6)}"
  end
end
