-- Prints the look the client resolves: at load, and each time it changes. The owner walkthrough
-- reads these lines from the client's log ("[example.look-hud] look ...").
local function report(why)
  if not oss.look then
    print("look " .. why .. ": this client has no oss.look")
    return
  end
  local l = oss.look()
  local colors = type(l.team_colors) == "table" and table.concat(l.team_colors, ";") or tostring(l.team_colors)
  -- variant_path raises when the host loaded no "banner" set (oss-pack run's offline host)
  local ok, style = pcall(oss.variant_path, "banner", "style.txt")
  print("look " .. why .. ": team_colors=" .. colors .. " banner=" .. tostring(l.banner)
    .. " style=" .. (ok and tostring(style) or "none"))
end

function on_load()
  report("load")
end

function on_look(changed)
  report("changed " .. table.concat(changed, ","))
end
