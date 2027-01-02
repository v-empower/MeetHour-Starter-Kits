// Feather icons, the set the Meet Hour dashboard themes name (the catalog's icon, featureIcons, videoFeatureIcons),
// looked up by the same kebab-case names the web kit uses.
import 'package:feather_icons/feather_icons.dart';
import 'package:flutter/widgets.dart';

/// The Feather icon called [name] (`book-open`, `edit-3` ...), or a circle when the name is unknown.
IconData featherIcon(String? name) => FeatherIconsMap[name?.trim()] ?? FeatherIcons.circle;

bool isFeatherIcon(String name) => FeatherIconsMap.containsKey(name);

class FeatherIcon extends StatelessWidget {
  const FeatherIcon(this.name, {super.key, this.size = 22, this.color, this.semanticLabel});

  final String? name;
  final double size;
  final Color? color;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) => Icon(featherIcon(name), size: size, color: color, semanticLabel: semanticLabel);
}
