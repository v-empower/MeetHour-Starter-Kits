# Small values the kit keeps (name → JSON): the demo data stamp, the host's Meeting settings.
class Setting < ApplicationRecord
  def self.get(name)
    find_by(name: name)&.value
  end

  def self.put(name, value)
    find_or_initialize_by(name: name).update!(value: value)
  end

  def self.forget(name)
    where(name: name).delete_all
  end
end
